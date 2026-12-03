import { randomBytes, scrypt as derive, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(derive);
const options = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 256) {
    throw new Error('Passwords must contain 12 to 256 characters.');
  }
  // Give each password its own random salt, so matching passwords do not produce matching hashes.
  const salt = randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, 64, options);
  // Keep the settings and salt with the hash so we can check the password later.
  return `scrypt$32768$8$1$${salt}$${key.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || password.length > 256 || typeof stored !== 'string')
    return false;
  // Only accept the hash format we generate, including the expected scrypt settings.
  const match = /^scrypt\$32768\$8\$1\$([a-f0-9]{32})\$([a-f0-9]{128})$/.exec(stored);
  if (!match) return false;
  const key = await scrypt(password, match[1], 64, options);
  // Compare the full result without stopping early at the first different byte.
  return timingSafeEqual(key, Buffer.from(match[2], 'hex'));
}

export const generatePassword = () => randomBytes(18).toString('base64url');
