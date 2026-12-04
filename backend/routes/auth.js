const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const db = require('../config/db');
const { OAuth2Client } = require('google-auth-library');
const jwksClient = require('jwks-rsa');
const { sendPasswordResetEmail } = require('../utils/mailer');

const router = express.Router();

const rateLimitMessage = { error: 'Shumë përpjekje. Provo sërish pas pak kohësh.' };

const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 orë
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitMessage,
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minuta
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitMessage,
});

const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minuta
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitMessage,
});

// POST /api/auth/register
router.post('/register', registerLimiter, async (req, res) => {
  const { full_name, email, password } = req.body;
  if (!full_name || !email || !password)
    return res.status(400).json({ error: 'Të gjitha fushat janë të detyrueshme' });

  try {
    const [existing] = await db.query('SELECT id FROM users WHERE email = ?', [email]);
    if (existing.length > 0)
      return res.status(409).json({ error: 'Email-i ekziston tashmë' });

    const hash = await bcrypt.hash(password, 12);
    const [result] = await db.query(
      'INSERT INTO users (full_name, email, password_hash) VALUES (?, ?, ?)',
      [full_name, email, hash]
    );

    const token = jwt.sign(
      { id: result.insertId, email, full_name, role: 'student' },
      process.env.JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.status(201).json({ token, user: { id: result.insertId, full_name, email, role: 'student' } });
  } catch (err) {
    console.error('register failed:', err);
    res.status(500).json({ error: 'Gabim serveri' });
  }
});

// POST /api/auth/login
router.post('/login', loginLimiter, async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password)
    return res.status(400).json({ error: 'Email dhe password janë të detyrueshme' });

  try {
    const [rows] = await db.query('SELECT * FROM users WHERE email = ?', [email]);
    if (rows.length === 0)
      return res.status(401).json({ error: 'Email ose password gabim' });

    const user = rows[0];
    if (!user.password_hash)
      return res.status(401).json({ error: 'Kjo llogari hyn me Google ose Apple. Përdor butonin përkatës.' });
    const match = await bcrypt.compare(password, user.password_hash);
    if (!match)
      return res.status(401).json({ error: 'Email ose password gabim' });

    const token = jwt.sign(
      { id: user.id, email: user.email, full_name: user.full_name, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: user.role === 'admin' ? '24h' : '30d' }
    );

    res.json({ token, user: { id: user.id, full_name: user.full_name, email: user.email, membership_type: user.membership_type, role: user.role } });
  } catch (err) {
    console.error('login failed:', err);
    res.status(500).json({ error: 'Gabim serveri' });
  }
});

// POST /api/auth/forgot-password
router.post('/forgot-password', forgotPasswordLimiter, async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: 'Email është i detyrueshëm' });

  const genericResponse = { message: 'Nëse ky email ekziston, të kemi dërguar udhëzimet për rivendosjen e fjalëkalimit.' };

  try {
    const [[user]] = await db.query('SELECT id, full_name, email FROM users WHERE email = ?', [email]);
    if (!user) return res.json(genericResponse); // don't reveal whether the email exists

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await db.query(
      'UPDATE users SET reset_token_hash = ?, reset_token_expires = ? WHERE id = ?',
      [tokenHash, expires, user.id]
    );

    const resetUrl = `${process.env.FRONTEND_URL}/reset-password?token=${rawToken}`;
    await sendPasswordResetEmail(user.email, user.full_name, resetUrl);

    res.json(genericResponse);
  } catch (err) {
    console.error('forgot-password failed:', err);
    res.status(500).json({ error: 'Gabim serveri' });
  }
});

// POST /api/auth/reset-password
router.post('/reset-password', async (req, res) => {
  const { token, new_password } = req.body;
  if (!token || !new_password) return res.status(400).json({ error: 'Token dhe fjalëkalimi i ri janë të detyrueshëm' });
  if (new_password.length < 6) return res.status(400).json({ error: 'Fjalëkalimi duhet të ketë të paktën 6 karaktere' });

  try {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const [[user]] = await db.query(
      'SELECT id FROM users WHERE reset_token_hash = ? AND reset_token_expires > NOW()',
      [tokenHash]
    );
    if (!user) return res.status(400).json({ error: 'Linku është i pavlefshëm ose ka skaduar. Kërko një link të ri.' });

    const hash = await bcrypt.hash(new_password, 12);
    await db.query(
      'UPDATE users SET password_hash = ?, reset_token_hash = NULL, reset_token_expires = NULL WHERE id = ?',
      [hash, user.id]
    );

    res.json({ success: true });
  } catch (err) {
    console.error('reset-password failed:', err);
    res.status(500).json({ error: 'Gabim serveri' });
  }
});

// ── Hyrja me Google / Apple ───────────────────────────────────────────────────
// Aplikacioni dërgon ID token-in e ofruesit; këtu verifikojmë nënshkrimin dhe
// audience-in, pastaj gjejmë/lidhim/krijojmë llogarinë dhe kthejmë JWT-në tonë.

const socialLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitMessage,
});

const envList = (name, fallback = '') =>
  (process.env[name] || fallback).split(',').map(s => s.trim()).filter(Boolean);

const googleClient = new OAuth2Client();
const appleJwks = jwksClient({ jwksUri: 'https://appleid.apple.com/auth/keys', cache: true, rateLimit: true });

function sessionFor(user) {
  const token = jwt.sign(
    { id: user.id, email: user.email, full_name: user.full_name, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: user.role === 'admin' ? '24h' : '30d' }
  );
  return {
    token,
    user: { id: user.id, full_name: user.full_name, email: user.email, membership_type: user.membership_type, role: user.role, has_password: !!user.password_hash },
  };
}

// column: 'google_id' | 'apple_id' (vlerë fikse, jo nga përdoruesi)
async function findOrCreateSocialUser({ column, providerId, email, emailVerified, fullName }) {
  const [[byProvider]] = await db.query(`SELECT * FROM users WHERE ${column} = ?`, [providerId]);
  if (byProvider) return byProvider;

  if (!email) {
    const e = new Error('Ofruesi nuk dërgoi email. Provo sërish ose regjistrohu me email.');
    e.status = 400;
    throw e;
  }
  email = email.toLowerCase();

  const [[byEmail]] = await db.query('SELECT * FROM users WHERE email = ?', [email]);
  if (byEmail) {
    // Lidhim llogarinë ekzistuese vetëm kur ofruesi garanton që email-i është i verifikuar.
    if (!emailVerified) {
      const e = new Error('Ky email ekziston tashmë. Hyr me email dhe fjalëkalim.');
      e.status = 409;
      throw e;
    }
    await db.query(`UPDATE users SET ${column} = ? WHERE id = ?`, [providerId, byEmail.id]);
    return byEmail;
  }

  const name = (fullName || '').trim() || email.split('@')[0];
  const [result] = await db.query(
    `INSERT INTO users (full_name, email, password_hash, ${column}) VALUES (?, ?, NULL, ?)`,
    [name, email, providerId]
  );
  const [[created]] = await db.query('SELECT * FROM users WHERE id = ?', [result.insertId]);
  return created;
}

// POST /api/auth/google  { idToken }
router.post('/google', socialLimiter, async (req, res) => {
  const { idToken } = req.body;
  if (!idToken) return res.status(400).json({ error: 'Mungon token-i i Google' });

  const audience = envList('GOOGLE_CLIENT_IDS');
  if (audience.length === 0) return res.status(503).json({ error: 'Hyrja me Google nuk është konfiguruar ende' });

  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({ idToken, audience });
    payload = ticket.getPayload();
  } catch (err) {
    console.error('google token verify failed:', err.message);
    return res.status(401).json({ error: 'Hyrja me Google dështoi. Provo sërish.' });
  }

  try {
    const user = await findOrCreateSocialUser({
      column: 'google_id',
      providerId: payload.sub,
      email: payload.email,
      emailVerified: payload.email_verified === true,
      fullName: payload.name,
    });
    res.json(sessionFor(user));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('google login failed:', err);
    res.status(500).json({ error: 'Gabim serveri' });
  }
});

function verifyAppleToken(idToken, audience) {
  return new Promise((resolve, reject) => {
    jwt.verify(
      idToken,
      (header, cb) => appleJwks.getSigningKey(header.kid, (err, key) => cb(err, key && key.getPublicKey())),
      { algorithms: ['RS256'], issuer: 'https://appleid.apple.com', audience },
      (err, decoded) => (err ? reject(err) : resolve(decoded))
    );
  });
}

// POST /api/auth/apple  { idToken, full_name? }
// Apple e dërgon emrin vetëm herën e parë, ndaj aplikacioni e kalon si full_name.
router.post('/apple', socialLimiter, async (req, res) => {
  const { idToken, full_name } = req.body;
  if (!idToken) return res.status(400).json({ error: 'Mungon token-i i Apple' });

  let payload;
  try {
    payload = await verifyAppleToken(idToken, envList('APPLE_CLIENT_IDS', 'com.jonaacademy.app'));
  } catch (err) {
    console.error('apple token verify failed:', err.message);
    return res.status(401).json({ error: 'Hyrja me Apple dështoi. Provo sërish.' });
  }

  try {
    const user = await findOrCreateSocialUser({
      column: 'apple_id',
      providerId: payload.sub,
      email: payload.email,
      emailVerified: payload.email_verified === true || payload.email_verified === 'true',
      fullName: typeof full_name === 'string' ? full_name.slice(0, 255) : '',
    });
    res.json(sessionFor(user));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('apple login failed:', err);
    res.status(500).json({ error: 'Gabim serveri' });
  }
});

module.exports = router;
