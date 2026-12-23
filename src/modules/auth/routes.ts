import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { users } from '../../db/schema.ts';
import {
  hashPassword,
  pickAvatarColor,
  signSessionToken,
  verifyPassword,
} from '../../lib/security.ts';
import {
  requireAuth,
  upsertExternalUser,
  type AuthRequest,
} from '../../middleware/auth.ts';
import { createRateLimiter } from '../../middleware/rateLimit.ts';

const authLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 40 });

const GOOGLE_STATE_COOKIE = 'strata_g_state';
const GOOGLE_EXCHANGE_COOKIE = 'strata_g_exchange';

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(80),
  email: z.string().trim().email('Please provide a valid email address.').max(160),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

interface PublicFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  storageBucket: string;
  messagingSenderId: string;
}

function readPublicFirebaseConfig(): PublicFirebaseConfig {
  let fileCfg: Partial<PublicFirebaseConfig> = {};
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      fileCfg = JSON.parse(
        fs.readFileSync(configPath, 'utf8'),
      ) as Partial<PublicFirebaseConfig>;
    }
  } catch {
    // Ignore missing or unreadable static file when env vars are used.
  }

  const fileProjectId =
    fileCfg.projectId && fileCfg.projectId !== 'remixed-project-id'
      ? fileCfg.projectId
      : '';

  return {
    apiKey: process.env['FIREBASE_API_KEY']?.trim() || fileCfg.apiKey || '',
    authDomain:
      process.env['FIREBASE_AUTH_DOMAIN']?.trim() || fileCfg.authDomain || '',
    projectId: process.env['FIREBASE_PROJECT_ID']?.trim() || fileProjectId,
    appId: process.env['FIREBASE_APP_ID']?.trim() || fileCfg.appId || '',
    storageBucket:
      process.env['FIREBASE_STORAGE_BUCKET']?.trim() ||
      fileCfg.storageBucket ||
      '',
    messagingSenderId:
      process.env['FIREBASE_MESSAGING_SENDER_ID']?.trim() ||
      fileCfg.messagingSenderId ||
      '',
  };
}

let transientOAuthSecret: string | null = null;
function getOAuthCookieSecret(): string {
  const configured = process.env['SESSION_SECRET'];
  if (configured && configured.length >= 16) return configured;
  if (!transientOAuthSecret) {
    transientOAuthSecret = crypto.randomBytes(32).toString('hex');
  }
  return transientOAuthSecret;
}

function signTransientCookie(payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getOAuthCookieSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

function verifyTransientCookie<T extends Record<string, unknown>>(
  rawValue: string | undefined,
): T | null {
  if (!rawValue) return null;
  const dotIdx = rawValue.indexOf('.');
  if (dotIdx <= 0) return null;
  const body = rawValue.slice(0, dotIdx);
  const sig = rawValue.slice(dotIdx + 1);
  if (!body || !sig) return null;

  const expected = crypto
    .createHmac('sha256', getOAuthCookieSecret())
    .update(body)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as T & { exp?: number };
    if (typeof parsed.exp === 'number' && parsed.exp <= Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(headerValue: string | undefined): Record<string, string> {
  if (!headerValue) return {};
  const result: Record<string, string> = {};
  for (const part of headerValue.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      result[key] = decodeURIComponent(val);
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  const fwdProto = req.headers['x-forwarded-proto'];
  const proto = Array.isArray(fwdProto) ? fwdProto[0] : fwdProto;
  return req.secure || proto === 'https';
}

function buildCookieHeader(
  req: Request,
  name: string,
  value: string,
  maxAgeSec: number,
): string {
  const secure = isHttpsRequest(req);
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function resolveGoogleRedirectUri(req: Request): string {
  const explicit = process.env['GOOGLE_REDIRECT_URI']?.trim();
  if (explicit) return explicit;

  const appUrl = process.env['APP_URL']?.trim();
  if (appUrl && /^https?:\/\//i.test(appUrl) && !appUrl.includes('MY_APP_URL')) {
    return `${appUrl.replace(/\/+$/, '')}/api/v1/auth/google/callback`;
  }

  const host = req.get('host') || 'localhost:3000';
  const proto = isHttpsRequest(req) ? 'https' : req.protocol || 'http';
  return `${proto}://${host}/api/v1/auth/google/callback`;
}

function renderGoogleCallbackPage(
  res: Response,
  ok: boolean,
  errorMessage?: string,
) {
  const payload = JSON.stringify(
    ok
      ? { type: 'STRATA_GOOGLE_AUTH_SUCCESS' }
      : {
          type: 'STRATA_GOOGLE_AUTH_ERROR',
          error: errorMessage || 'Google authentication failed.',
        },
  );
  const fallbackUrl = ok
    ? '/?googleAuth=success'
    : `/?googleAuthError=${encodeURIComponent(errorMessage || 'Google authentication failed.')}`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!doctype html>
<html>
  <head><meta charset="utf-8"><title>Completing Sign-In</title></head>
  <body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#0f172a;color:#f8fafc;">
    <p>Completing Google sign-in...</p>
    <script>
      (function () {
        var payload = ${payload};
        if (window.opener && !window.opener.closed) {
          try {
            window.opener.postMessage(payload, window.location.origin);
            window.close();
            return;
          } catch (e) {}
        }
        window.location.replace(${JSON.stringify(fallbackUrl)});
      })();
    </script>
  </body>
</html>`);
}

export const authRouter = Router();

authRouter.get('/config', (_req, res) => {
  const googleClientId = process.env['GOOGLE_CLIENT_ID']?.trim() || '';
  const googleClientSecret = process.env['GOOGLE_CLIENT_SECRET']?.trim() || '';
  const firebase = readPublicFirebaseConfig();

  res.json({
    googleOAuthEnabled: Boolean(googleClientId && googleClientSecret),
    firebase,
  });
});

authRouter.get('/google', (req, res) => {
  const clientId = process.env['GOOGLE_CLIENT_ID']?.trim();
  const clientSecret = process.env['GOOGLE_CLIENT_SECRET']?.trim();
  if (!clientId || !clientSecret) {
    res.status(503).json({
      error:
        'Direct Google OAuth is not configured on this server (missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).',
    });
    return;
  }

  const state = crypto.randomBytes(24).toString('base64url');
  const nonce = crypto.randomBytes(16).toString('base64url');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier)
    .digest('base64url');
  const redirectUri = resolveGoogleRedirectUri(req);

  const signedState = signTransientCookie({
    state,
    nonce,
    codeVerifier,
    redirectUri,
    exp: Date.now() + 10 * 60 * 1000,
  });

  res.setHeader(
    'Set-Cookie',
    buildCookieHeader(req, GOOGLE_STATE_COOKIE, signedState, 600),
  );

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', 'openid email profile');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('nonce', nonce);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('prompt', 'select_account');

  res.redirect(authUrl.toString());
});

authRouter.get('/google/callback', async (req, res) => {
  const clientId = process.env['GOOGLE_CLIENT_ID']?.trim();
  const clientSecret = process.env['GOOGLE_CLIENT_SECRET']?.trim();
  if (!clientId || !clientSecret) {
    renderGoogleCallbackPage(
      res,
      false,
      'Google OAuth credentials are not configured on the server.',
    );
    return;
  }

  const oauthError =
    typeof req.query['error'] === 'string' ? req.query['error'] : null;
  if (oauthError) {
    renderGoogleCallbackPage(res, false, `Google sign-in cancelled: ${oauthError}`);
    return;
  }

  const code = typeof req.query['code'] === 'string' ? req.query['code'] : '';
  const state =
    typeof req.query['state'] === 'string' ? req.query['state'] : '';

  const cookies = parseCookies(req.headers.cookie);
  const statePayload = verifyTransientCookie<{
    state: string;
    nonce: string;
    codeVerifier: string;
    redirectUri: string;
  }>(cookies[GOOGLE_STATE_COOKIE]);

  if (!code || !state || !statePayload || statePayload.state !== state) {
    renderGoogleCallbackPage(
      res,
      false,
      'Invalid or expired Google authentication state. Please try again.',
    );
    return;
  }

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: statePayload.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: statePayload.codeVerifier,
      }),
    });

    const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
      id_token?: string;
      error_description?: string;
      error?: string;
    };

    if (!tokenRes.ok || !tokenJson.id_token) {
      renderGoogleCallbackPage(
        res,
        false,
        tokenJson.error_description ||
          tokenJson.error ||
          'Failed to exchange Google authorization code.',
      );
      return;
    }

    const infoRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(tokenJson.id_token)}`,
    );
    const info = (await infoRes.json().catch(() => ({}))) as {
      aud?: string;
      sub?: string;
      email?: string;
      email_verified?: string | boolean;
      name?: string;
      nonce?: string;
    };

    const emailVerified =
      info.email_verified === true || info.email_verified === 'true';

    if (
      !infoRes.ok ||
      info.aud !== clientId ||
      !info.sub ||
      !info.email ||
      !emailVerified ||
      (info.nonce && info.nonce !== statePayload.nonce)
    ) {
      renderGoogleCallbackPage(
        res,
        false,
        'Google identity verification failed.',
      );
      return;
    }

    const user = await upsertExternalUser(
      `google:${info.sub}`,
      info.email,
      info.name,
    );

    const exchangeCookie = signTransientCookie({
      userId: user.id,
      exp: Date.now() + 2 * 60 * 1000,
    });

    res.setHeader('Set-Cookie', [
      buildCookieHeader(req, GOOGLE_STATE_COOKIE, '', 0),
      buildCookieHeader(req, GOOGLE_EXCHANGE_COOKIE, exchangeCookie, 120),
    ]);
    renderGoogleCallbackPage(res, true);
  } catch (err) {
    console.error('Google OAuth callback error:', err);
    renderGoogleCallbackPage(
      res,
      false,
      'Unable to complete Google sign-in right now.',
    );
  }
});

authRouter.post('/google/exchange', async (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  const payload = verifyTransientCookie<{ userId: number }>(
    cookies[GOOGLE_EXCHANGE_COOKIE],
  );

  res.setHeader(
    'Set-Cookie',
    buildCookieHeader(req, GOOGLE_EXCHANGE_COOKIE, '', 0),
  );

  if (!payload || typeof payload.userId !== 'number') {
    res.status(401).json({ error: 'Google sign-in session expired or missing.' });
    return;
  }

  try {
    const found = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        name: users.name,
        avatarColor: users.avatarColor,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.id, payload.userId))
      .limit(1);

    if (!found[0]) {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }

    const token = signSessionToken(found[0].id, found[0].email);
    res.json({ token, user: found[0] });
  } catch (error) {
    console.error('Google exchange failed:', error);
    res.status(500).json({ error: 'Unable to finalize Google sign-in.' });
  }
});

authRouter.post('/register', authLimiter, async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid registration payload.',
    });
    return;
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const passwordHash = hashPassword(parsed.data.password);
  const uid = `local:${crypto.randomUUID()}`;
  const avatarColor = pickAvatarColor(normalizedEmail);

  try {
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (existing[0]) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const [created] = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        name: parsed.data.name,
        passwordHash,
        avatarColor,
      })
      .returning({
        id: users.id,
        uid: users.uid,
        email: users.email,
        name: users.name,
        avatarColor: users.avatarColor,
        createdAt: users.createdAt,
      });

    const token = signSessionToken(created.id, created.email);
    res.status(201).json({ token, user: created });
  } catch (error) {
    console.error('User registration failed:', error);
    res.status(500).json({ error: 'Unable to complete registration right now.' });
  }
});

authRouter.post('/login', authLimiter, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Invalid login credentials.',
    });
    return;
  }

  const normalizedEmail = parsed.data.email.toLowerCase();

  try {
    const found = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        name: users.name,
        passwordHash: users.passwordHash,
        avatarColor: users.avatarColor,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    const userRecord = found[0];
    if (!userRecord || !userRecord.passwordHash) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const valid = verifyPassword(parsed.data.password, userRecord.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = signSessionToken(userRecord.id, userRecord.email);
    res.json({
      token,
      user: {
        id: userRecord.id,
        uid: userRecord.uid,
        email: userRecord.email,
        name: userRecord.name,
        avatarColor: userRecord.avatarColor,
        createdAt: userRecord.createdAt,
      },
    });
  } catch (error) {
    console.error('User login failed:', error);
    res.status(500).json({ error: 'Unable to sign in right now.' });
  }
});

authRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  res.json({ user: req.authUser });
});

