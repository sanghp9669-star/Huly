import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { pickAvatarColor, verifySessionToken } from '../lib/security.ts';

export interface AuthenticatedUser {
  id: number;
  uid: string | null;
  email: string;
  name: string;
  avatarColor: string;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

export async function upsertExternalUser(
  uid: string,
  email: string,
  displayName?: string,
): Promise<AuthenticatedUser> {
  const normalizedEmail = email.toLowerCase().trim();
  const safeName =
    displayName?.trim() || normalizedEmail.split('@')[0] || 'Team Member';

  const existingByUid = await db
    .select({
      id: users.id,
      uid: users.uid,
      email: users.email,
      name: users.name,
      avatarColor: users.avatarColor,
    })
    .from(users)
    .where(eq(users.uid, uid))
    .limit(1);

  if (existingByUid[0]) {
    return existingByUid[0];
  }

  const existingByEmail = await db
    .select({
      id: users.id,
      uid: users.uid,
      email: users.email,
      name: users.name,
      avatarColor: users.avatarColor,
    })
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  if (existingByEmail[0]) {
    const updated = await db
      .update(users)
      .set({ uid, updatedAt: new Date() })
      .where(eq(users.id, existingByEmail[0].id))
      .returning({
        id: users.id,
        uid: users.uid,
        email: users.email,
        name: users.name,
        avatarColor: users.avatarColor,
      });
    return updated[0];
  }

  try {
    const inserted = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        name: safeName,
        avatarColor: pickAvatarColor(normalizedEmail),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          updatedAt: new Date(),
        },
      })
      .returning({
        id: users.id,
        uid: users.uid,
        email: users.email,
        name: users.name,
        avatarColor: users.avatarColor,
      });

    return inserted[0];
  } catch (err) {
    // Handle concurrent race if another request inserted the same email milliseconds earlier
    const retryByEmail = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        name: users.name,
        avatarColor: users.avatarColor,
      })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);
    if (retryByEmail[0]) {
      return retryByEmail[0];
    }
    throw err;
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token is empty.' });
    return;
  }

  // 1. Local HMAC-signed session token
  if (token.startsWith('st_')) {
    const payload = verifySessionToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Invalid or expired session token.' });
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
        })
        .from(users)
        .where(eq(users.id, payload.sub))
        .limit(1);

      if (!found[0]) {
        res.status(401).json({ error: 'Account not found.' });
        return;
      }
      req.authUser = found[0];
      next();
      return;
    } catch (error) {
      console.error('Auth lookup error:', error);
      res.status(500).json({ error: 'Authentication service unavailable.' });
      return;
    }
  }

  // 2. Firebase ID token (Google Sign-In)
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email) {
      res.status(401).json({ error: 'Authenticated account lacks an email.' });
      return;
    }
    req.authUser = await upsertExternalUser(
      decoded.uid,
      decoded.email,
      decoded.name,
    );
    next();
  } catch (error) {
    console.error('Firebase token verification failed:', error);
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
};
