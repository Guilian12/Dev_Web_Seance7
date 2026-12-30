const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');

const memory = {
  users: [],
  sessions: [],
  codes: []
};

const databaseUrl = process.env.DATABASE_URL;
let pool = databaseUrl ? new Pool({ connectionString: databaseUrl }) : null;

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

async function initDatabase() {
  if (!pool) return false;
  try {
    const schema = fs.readFileSync(path.join(__dirname, '..', 'sql', 'schema.sql'), 'utf8');
    await pool.query(schema);
    return true;
  } catch (error) {
    console.warn('PostgreSQL indisponible: utilisation du stockage mémoire pour ce lancement.');
    await pool.end().catch(() => {});
    pool = null;
    return false;
  }
}

async function findUserByEmail(email) {
  const normalized = normalizeEmail(email);
  if (pool) {
    const result = await pool.query('SELECT * FROM users WHERE email = $1', [normalized]);
    return result.rows[0] || null;
  }
  return memory.users.find((user) => user.email === normalized) || null;
}

async function createUser({ firstName, lastName, email, passwordHash }) {
  const normalized = normalizeEmail(email);
  if (pool) {
    const result = await pool.query(
      `INSERT INTO users (first_name, last_name, email, password_hash)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [firstName.trim(), lastName.trim(), normalized, passwordHash]
    );
    return result.rows[0];
  }
  const crypto = require('crypto');
  const user = {
    id: crypto.randomUUID(),
    first_name: firstName.trim(),
    last_name: lastName.trim(),
    email: normalized,
    password_hash: passwordHash,
    created_at: new Date()
  };
  memory.users.push(user);
  return user;
}

async function updatePassword(userId, passwordHash) {
  if (pool) {
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, userId]);
  } else {
    const user = memory.users.find((item) => item.id === userId);
    if (user) user.password_hash = passwordHash;
  }
}

async function createSession(userId, token, expiresAt) {
  if (pool) {
    await pool.query(
      'INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, $3)',
      [token, userId, expiresAt]
    );
  } else {
    memory.sessions.push({ token, user_id: userId, expires_at: expiresAt });
  }
}

async function findSession(token) {
  if (pool) {
    const result = await pool.query(
      `SELECT s.token, s.expires_at, u.* FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = $1 AND s.expires_at > NOW()`,
      [token]
    );
    return result.rows[0] || null;
  }
  const session = memory.sessions.find((item) => item.token === token && item.expires_at > new Date());
  if (!session) return null;
  return memory.users.find((user) => user.id === session.user_id) || null;
}

async function deleteSession(token) {
  if (pool) await pool.query('DELETE FROM sessions WHERE token = $1', [token]);
  else memory.sessions = memory.sessions.filter((item) => item.token !== token);
}

async function deleteUserSessions(userId, keepToken) {
  if (pool) {
    if (keepToken) await pool.query('DELETE FROM sessions WHERE user_id = $1 AND token <> $2', [userId, keepToken]);
    else await pool.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
  } else {
    memory.sessions = memory.sessions.filter((item) => item.user_id !== userId || (keepToken && item.token === keepToken));
  }
}

async function invalidateResetCodes(userId) {
  if (pool) await pool.query('UPDATE password_reset_codes SET used = TRUE WHERE user_id = $1', [userId]);
  else memory.codes.forEach((code) => { if (code.user_id === userId) code.used = true; });
}

async function createResetCode(userId, code, expiresAt) {
  await invalidateResetCodes(userId);
  if (pool) {
    await pool.query(
      'INSERT INTO password_reset_codes (user_id, code, expires_at) VALUES ($1, $2, $3)',
      [userId, code, expiresAt]
    );
  } else {
    memory.codes.push({ id: require('crypto').randomUUID(), user_id: userId, code, expires_at: expiresAt, used: false });
  }
}

async function findResetCodeByEmail(email) {
  const user = await findUserByEmail(email);
  if (!user) return null;
  if (pool) {
    const result = await pool.query(
      `SELECT c.* FROM password_reset_codes c
       WHERE c.user_id = $1 AND c.used = FALSE AND c.expires_at > NOW()
       ORDER BY c.created_at DESC LIMIT 1`,
      [user.id]
    );
    return result.rows[0] ? { user, code: result.rows[0] } : null;
  }
  const code = memory.codes
    .filter((item) => item.user_id === user.id && !item.used && item.expires_at > new Date())
    .sort((a, b) => b.created_at - a.created_at)[0];
  return code ? { user, code } : null;
}

async function consumeResetCode(email, code) {
  const user = await findUserByEmail(email);
  if (!user) return null;
  if (pool) {
    const result = await pool.query(
      `SELECT id FROM password_reset_codes
       WHERE user_id = $1 AND code = $2 AND used = FALSE AND expires_at > NOW()
       ORDER BY created_at DESC LIMIT 1`,
      [user.id, code]
    );
    if (!result.rows[0]) return null;
    await pool.query('UPDATE password_reset_codes SET used = TRUE WHERE id = $1', [result.rows[0].id]);
    return user;
  }
  const reset = memory.codes.find((item) =>
    item.user_id === user.id && item.code === code && !item.used && item.expires_at > new Date()
  );
  if (!reset) return null;
  reset.used = true;
  return user;
}

module.exports = {
  initDatabase,
  normalizeEmail,
  findUserByEmail,
  createUser,
  updatePassword,
  createSession,
  findSession,
  deleteSession,
  deleteUserSessions,
  createResetCode,
  findResetCodeByEmail,
  consumeResetCode
};
