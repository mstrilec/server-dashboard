import argon2 from 'argon2';

export function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, { type: argon2.argon2id });
}

/**
 * argon2.verify returns false on a plain mismatch and throws only when the hash itself is
 * unusable. That must not look like a wrong password, so the error propagates (and is logged
 * by the error handler as a 500).
 */
export function verifyPassword(hash: string, plain: string): Promise<boolean> {
  return argon2.verify(hash, plain);
}
