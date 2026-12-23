import { describe, expect, it } from 'vitest';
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
});
