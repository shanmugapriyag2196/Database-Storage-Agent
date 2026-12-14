// Usage: npm run hash-password -- "your-password"
// Prints salt:hash to paste into ADMIN_PASSWORD_HASH. The password is never stored.
import { randomBytes, scryptSync } from 'node:crypto';

const password = process.argv[2];
const MIN_LENGTH = 7;
if (!password || password.length < MIN_LENGTH) {
  console.error(`Provide a password of at least ${MIN_LENGTH} characters as the first argument.`);
  process.exit(1);
}
if (password.length < 12) {
  console.error('Warning: passwords under 12 characters are easy to guess on a public site. Consider a longer one.');
}
const salt = randomBytes(16).toString('hex');
const hash = scryptSync(password, salt, 64).toString('hex');
console.log(`${salt}:${hash}`);
