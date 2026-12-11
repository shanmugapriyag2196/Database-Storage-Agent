// Usage: npm run hash-password -- "your-password"
// Prints salt:hash to paste into ADMIN_PASSWORD_HASH. The password is never stored.
import { randomBytes, scryptSync } from 'node:crypto';

const password = process.argv[2];
if (!password || password.length < 12) {
  console.error('Provide a password of at least 12 characters as the first argument.');
  process.exit(1);
}
const salt = randomBytes(16).toString('hex');
const hash = scryptSync(password, salt, 64).toString('hex');
console.log(`${salt}:${hash}`);
