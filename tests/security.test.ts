import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../server.ts';
import {
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from '../src/lib/security.ts';
import { normalizeProjectKey, slugify } from '../src/lib/slug.ts';

describe('Security & Slug Helpers', () => {
  it('hashes and verifies passwords with scrypt timing-safe check', () => {
    const hash = hashPassword('StrataSecurePass!2026');
    expect(hash).toContain(':');
    expect(verifyPassword('StrataSecurePass!2026', hash)).toBe(true);
    expect(verifyPassword('WrongPassword', hash)).toBe(false);
  });

  it('signs and verifies local HMAC session tokens', () => {
    const token = signSessionToken(42, 'alice@example.com');
    expect(token.startsWith('st_')).toBe(true);

    const payload = verifySessionToken(token);
    expect(payload).not.toBeNull();
    expect(payload?.sub).toBe(42);
    expect(payload?.email).toBe('alice@example.com');

    // Tampered token must fail verification
    const tampered = `${token.slice(0, -4)}abcd`;
    expect(verifySessionToken(tampered)).toBeNull();
  });

  it('normalizes workspace slugs and project keys', () => {
    expect(slugify('  Acme Core Engineering! ')).toBe('acme-core-engineering');
    expect(normalizeProjectKey('core-api_2')).toBe('COREAP');
    expect(normalizeProjectKey('dev')).toBe('DEV');
  });

  it('serves runtime auth config with env overrides and sets COOP header', async () => {
    const app = createApp();
    const prevId = process.env['GOOGLE_CLIENT_ID'];
    const prevSecret = process.env['GOOGLE_CLIENT_SECRET'];
    const prevFbProj = process.env['FIREBASE_PROJECT_ID'];

    try {
      delete process.env['GOOGLE_CLIENT_ID'];
      delete process.env['GOOGLE_CLIENT_SECRET'];
      process.env['FIREBASE_PROJECT_ID'] = 'custom-prod-proj';

      const res = await request(app).get('/api/v1/auth/config');
      expect(res.status).toBe(200);
      expect(res.headers['cross-origin-opener-policy']).toBe(
        'same-origin-allow-popups',
      );
      expect(res.body.googleOAuthEnabled).toBe(false);
      expect(res.body.firebase.projectId).toBe('custom-prod-proj');

      const unconfiguredGoogle = await request(app).get('/api/v1/auth/google');
      expect(unconfiguredGoogle.status).toBe(503);

      process.env['GOOGLE_CLIENT_ID'] = 'test-google-client-id';
      process.env['GOOGLE_CLIENT_SECRET'] = 'test-google-client-secret';

      const configuredRes = await request(app).get('/api/v1/auth/config');
      expect(configuredRes.body.googleOAuthEnabled).toBe(true);

      const oauthStart = await request(app)
        .get('/api/v1/auth/google')
        .set('Host', 'strata.example.com')
        .set('X-Forwarded-Proto', 'https');
      expect(oauthStart.status).toBe(302);
      expect(oauthStart.headers['location']).toContain(
        'https://accounts.google.com/o/oauth2/v2/auth',
      );
      expect(oauthStart.headers['location']).toContain(
        'code_challenge_method=S256',
      );
      expect(oauthStart.headers['set-cookie']?.[0]).toContain('strata_g_state=');

      const badExchange = await request(app).post('/api/v1/auth/google/exchange');
      expect(badExchange.status).toBe(401);
    } finally {
      if (prevId === undefined) delete process.env['GOOGLE_CLIENT_ID'];
      else process.env['GOOGLE_CLIENT_ID'] = prevId;
      if (prevSecret === undefined) delete process.env['GOOGLE_CLIENT_SECRET'];
      else process.env['GOOGLE_CLIENT_SECRET'] = prevSecret;
      if (prevFbProj === undefined) delete process.env['FIREBASE_PROJECT_ID'];
      else process.env['FIREBASE_PROJECT_ID'] = prevFbProj;
    }
  });
});

