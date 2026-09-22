require('dotenv').config();

const auth = require('../lib/auth');
const { audit } = require('../lib/operations');
if (require('../lib/appStorage').storageMode() === 'postgres') {
  console.error('This reset utility is file-only. Use an authenticated administrator to manage PostgreSQL-backed accounts; no local reset was performed.');
  process.exit(1);
}

const username = process.env.ADMIN_USERNAME;
const password = process.env.ADMIN_PASSWORD;

if (!username || !password || password.length < 12) {
  console.error('Set ADMIN_USERNAME and an ADMIN_PASSWORD of at least 12 characters before running this command.');
  process.exit(1);
}

auth.ensureSeedUser();
if (!auth.findUser(username)) {
  console.error(`No existing administrator named ${username} was found in DATA_DIR.`);
  process.exit(1);
}

audit('host-administrator', 'password.reset.requested', { target: username });
auth.updateUserPassword(username, password);
audit('host-administrator', 'password.reset.completed', { target: username });
console.log(`Password reset for ${username}. Previously issued sessions are now invalid.`);
