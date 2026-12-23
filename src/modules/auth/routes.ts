import crypto from 'node:crypto';
import { Router } from 'express';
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
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { createRateLimiter } from '../../middleware/rateLimit.ts';

const authLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 40 });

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

export const authRouter = Router();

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
