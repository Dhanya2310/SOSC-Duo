'use strict';
const bcrypt = require('bcryptjs');
const { pool } = require('../lib/db');

(async () => {
  const [username, password] = process.argv.slice(2);
  if (!username || !password || password.length < 8 || password.length > 72) {
    console.error('Usage: npm run reset-password -- <username> <new-password, 8-72 characters>');
    process.exit(1);
  }
  const hash = await bcrypt.hash(password, 10);
  const r = await pool.query('UPDATE users SET password_hash = $1 WHERE username = $2 RETURNING id',
    [hash, username.toLowerCase()]);
  console.log(r.rowCount ? `Password updated for ${username}.` : `No user named ${username}.`);
  await pool.end();
})().catch((e) => { console.error(e.message); process.exit(1); });