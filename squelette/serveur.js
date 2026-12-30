require('dotenv').config();

const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const swaggerUi = require('swagger-ui-express');
const db = require('./src/db');

const app = express();
const port = Number(process.env.PORT || 3000);
const sessionMaxAge = 2 * 60 * 60 * 1000;
const cookieName = 'cyclofix_session';

app.set('view engine', 'ejs');
app.set('views', './views');
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(express.static('./public'));

function passwordIsValid(password) {
  return typeof password === 'string' &&
    password.length >= 10 &&
    /\d/.test(password);
}

function readCookie(req) {
  const cookies = (req.headers.cookie || '').split(';');
  for (const item of cookies) {
    const separator = item.indexOf('=');
    if (separator === -1) continue;
    const name = item.slice(0, separator).trim();
    if (name === cookieName) return decodeURIComponent(item.slice(separator + 1).trim());
  }
  return null;
}

async function currentUser(req) {
  const token = readCookie(req);
  if (!token) return null;
  return db.findSession(token);
}

async function requireLogin(req, res, next) {
  const user = await currentUser(req);
  if (!user) {
    const returnTo = req.originalUrl;
    return res.redirect(`/connexion?returnTo=${encodeURIComponent(returnTo)}`);
  }
  req.currentUser = user;
  req.sessionToken = readCookie(req);
  res.locals.currentUser = user;
  next();
}

app.use(async (req, res, next) => {
  res.locals.currentUser = await currentUser(req);
  res.locals.message = req.query.message || null;
  next();
});

function formView(res, view, locals = {}) {
  return res.render(view, { message: null, errors: {}, values: {}, ...locals });
}

app.get('/', (req, res) => res.render('home', {
  message: req.query.message || null,
  values: {},
  errors: {}
}));

app.get('/inscription', (req, res) => formView(res, 'register'));
app.get('/register', (req, res) => res.redirect('/inscription'));

app.post(['/inscription', '/register'], async (req, res) => {
  const values = {
    prenom: String(req.body.prenom || req.body.firstName || '').trim(),
    nom: String(req.body.nom || req.body.lastName || '').trim(),
    email: String(req.body.email || '').trim()
  };
  const password = req.body.motdepasse || req.body.password || '';
  const confirmation = req.body.motdepasse_confirmation || req.body.passwordConfirmation || '';
  const errors = {};

  if (!values.prenom) errors.prenom = 'Le prénom est obligatoire.';
  if (!values.nom) errors.nom = 'Le nom est obligatoire.';
  if (!values.email) errors.email = 'L’email est obligatoire.';
  if (!passwordIsValid(password)) errors.motdepasse = 'Le mot de passe doit contenir au moins 10 caractères et un chiffre.';
  if (password !== confirmation) errors.motdepasse_confirmation = 'Les mots de passe ne correspondent pas.';

  if (Object.keys(errors).length) {
    return res.status(400).render('register', { values, errors, message: null });
  }

  if (await db.findUserByEmail(values.email)) {
    return res.status(409).render('register', {
      values,
      errors: { email: 'Un compte existe déjà avec cet email.' },
      message: null
    });
  }

  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await db.createUser({
      firstName: values.prenom,
      lastName: values.nom,
      email: values.email,
      passwordHash
    });
    const token = await createSessionForUser(res, user.id);
    res.redirect('/espace');
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).render('register', {
        values,
        errors: { email: 'Un compte existe déjà avec cet email.' },
        message: null
      });
    }
    console.error(error);
    res.status(500).render('register', {
      values,
      errors: { general: 'Une erreur est survenue. Réessayez.' },
      message: null
    });
  }
});

async function createSessionForUser(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + sessionMaxAge);
  await db.createSession(userId, token, expiresAt);
  res.cookie(cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: sessionMaxAge
  });
  return token;
}

let dummyHash;
bcrypt.hash('DummyPassword1', 12).then((hash) => { dummyHash = hash; });

app.get(['/connexion', '/login'], (req, res) => formView(res, 'login', {
  values: { returnTo: req.query.returnTo || '' }
}));

app.post(['/connexion', '/login'], async (req, res) => {
  const email = String(req.body.email || '').trim();
  const password = String(req.body.motdepasse || req.body.password || '');
  const returnTo = String(req.body.returnTo || '').trim();
  const user = await db.findUserByEmail(email);
  const hash = user ? user.password_hash : dummyHash;
  const valid = hash ? await bcrypt.compare(password, hash) : false;
  if (!user || !valid) {
    return res.status(401).render('login', {
      values: { email, returnTo },
      errors: { general: 'Email ou mot de passe incorrect.' },
      message: null
    });
  }
  await createSessionForUser(res, user.id);
  const safeReturn = returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/espace';
  res.redirect(safeReturn);
});

app.post(['/deconnexion', '/logout'], async (req, res) => {
  const token = readCookie(req);
  if (token) await db.deleteSession(token);
  res.clearCookie(cookieName);
  res.redirect('/connexion?message=Vous êtes déconnecté');
});
app.get(['/deconnexion', '/logout'], async (req, res) => {
  const token = readCookie(req);
  if (token) await db.deleteSession(token);
  res.clearCookie(cookieName);
  res.redirect('/connexion?message=Vous êtes déconnecté');
});

app.get(['/espace', '/mon-compte', '/account'], requireLogin, (req, res) => {
  res.render('account', { message: req.query.message || null, user: req.currentUser });
});

app.get(['/mot-de-passe', '/change-password'], requireLogin, (req, res) =>
  formView(res, 'change-password')
);

app.post(['/mot-de-passe', '/change-password'], requireLogin, async (req, res) => {
  const currentPassword = String(req.body.motdepasse_actuel || req.body.currentPassword || '');
  const newPassword = String(req.body.nouveau_motdepasse || req.body.password || '');
  const confirmation = String(req.body.nouveau_motdepasse_confirmation || req.body.passwordConfirmation || '');
  const errors = {};
  const valid = await bcrypt.compare(currentPassword, req.currentUser.password_hash);
  if (!valid) errors.actuel = 'Mot de passe actuel incorrect.';
  if (!passwordIsValid(newPassword)) errors.nouveau = 'Le nouveau mot de passe doit contenir au moins 10 caractères et un chiffre.';
  if (newPassword !== confirmation) errors.confirmation = 'Les nouveaux mots de passe ne correspondent pas.';
  if (Object.keys(errors).length) {
    return res.status(400).render('change-password', { errors, values: {}, message: null });
  }
  const hash = await bcrypt.hash(newPassword, 12);
  await db.updatePassword(req.currentUser.id, hash);
  await db.deleteUserSessions(req.currentUser.id, req.sessionToken);
  res.redirect('/espace?message=Mot de passe changé');
});

app.get(['/mot-de-passe-oublie', '/forgot-password'], (req, res) =>
  formView(res, 'forgot-request')
);

app.post(['/mot-de-passe-oublie/demander', '/api/password-reset/request', '/forgot-password/request'], async (req, res) => {
  const email = String(req.body.email || '').trim();
  const user = await db.findUserByEmail(email);
  if (user) {
    const code = String(Math.floor(100000 + crypto.randomInt(900000)));
    await db.createResetCode(user.id, code, new Date(Date.now() + 15 * 60 * 1000));
  }
  const message = 'Si un compte existe avec cet email, un code a été créé. Appelez-nous au 03 84 00 00 00.';
  if (req.path.startsWith('/api/')) {
    return res.json({ message });
  }
  res.render('forgot-request', { values: { email }, errors: {}, message });
});

app.get(['/mot-de-passe-oublie/reinitialiser', '/forgot-password/reset'], (req, res) =>
  formView(res, 'forgot-reset')
);

app.post(['/mot-de-passe-oublie/reinitialiser', '/api/password-reset/reset', '/forgot-password/reset'], async (req, res) => {
  const email = String(req.body.email || '').trim();
  const code = String(req.body.code || '').trim();
  const password = String(req.body.nouveau_motdepasse || req.body.password || '');
  const confirmation = String(req.body.nouveau_motdepasse_confirmation || req.body.passwordConfirmation || '');
  const errors = {};
  if (!passwordIsValid(password)) errors.nouveau = 'Le mot de passe doit contenir au moins 10 caractères et un chiffre.';
  if (password !== confirmation) errors.confirmation = 'Les mots de passe ne correspondent pas.';

  if (Object.keys(errors).length) {
    if (req.path.startsWith('/api/')) return res.status(400).json({ error: 'Code ou mot de passe invalide.' });
    return res.status(400).render('forgot-reset', { values: { email, code: '' }, errors, message: null });
  }
  const user = await db.consumeResetCode(email, code);
  if (!user) {
    if (req.path.startsWith('/api/')) return res.status(400).json({ error: 'Code ou mot de passe invalide.' });
    return res.status(400).render('forgot-reset', {
      values: { email, code: '' },
      errors: { general: 'Code invalide.' },
      message: null
    });
  }

  const hash = await bcrypt.hash(password, 12);
  await db.updatePassword(user.id, hash);
  await db.deleteUserSessions(user.id, null);
  if (req.path.startsWith('/api/')) {
    return res.json({ message: 'Mot de passe changé, connectez-vous.' });
  }
  res.redirect('/connexion?message=Mot de passe changé, connectez-vous.');
});

function checkKarimKey(req) {
  const configured = process.env.KARIM_API_KEY;
  if (!configured) return false;
  const authorization = req.headers.authorization || '';
  const bearer = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  const supplied = req.headers['x-api-key'] || bearer;
  try {
    return crypto.timingSafeEqual(Buffer.from(String(supplied)), Buffer.from(configured));
  } catch {
    return false;
  }
}

app.get('/api/reset-codes', async (req, res) => {
  if (!checkKarimKey(req)) return res.status(401).json({ error: 'Clé API invalide.' });
  const email = String(req.query.email || '').trim();
  const result = await db.findResetCodeByEmail(email);
  if (!result) return res.status(404).json({ error: 'Code introuvable.' });
  res.json({
    email: db.normalizeEmail(email),
    code: result.code.code,
    expiresAt: result.code.expires_at
  });
});

const swaggerDocument = {
  openapi: '3.0.3',
  info: { title: 'Cyclo\'Fix API', version: '1.0.0' },
  servers: [{ url: '/' }],
  paths: {
    '/inscription': {
      post: { summary: 'Créer un compte', requestBody: { content: { 'application/x-www-form-urlencoded': { schema: { type: 'object', required: ['prenom', 'nom', 'email', 'motdepasse', 'motdepasse_confirmation'], properties: { prenom: { type: 'string' }, nom: { type: 'string' }, email: { type: 'string' }, motdepasse: { type: 'string' }, motdepasse_confirmation: { type: 'string' } } } } } }, responses: { 302: { description: 'Compte créé' } } }
    },
    '/connexion': {
      post: { summary: 'Se connecter', requestBody: { content: { 'application/x-www-form-urlencoded': { schema: { type: 'object', required: ['email', 'motdepasse'], properties: { email: { type: 'string' }, motdepasse: { type: 'string' } } } } } }, responses: { 302: { description: 'Connecté' } } }
    },
    '/api/password-reset/request': {
      post: { summary: 'Demander un code de récupération', requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['email'], properties: { email: { type: 'string' } } } } } }, responses: { 200: { description: 'Réponse discrète' } } }
    },
    '/api/password-reset/reset': {
      post: { summary: 'Changer le mot de passe avec un code', requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['email', 'code', 'password', 'passwordConfirmation'], properties: { email: { type: 'string' }, code: { type: 'string' }, password: { type: 'string' }, passwordConfirmation: { type: 'string' } } } } } }, responses: { 200: { description: 'Mot de passe changé' } } }
    },
    '/api/reset-codes': {
      get: {
        summary: 'Lire un code de récupération (outil Karim)',
        security: [{ ApiKeyAuth: [] }],
        parameters: [{ name: 'email', in: 'query', required: true, schema: { type: 'string' } }],
        responses: { 200: { description: 'Code et date de fin' }, 401: { description: 'Clé API invalide' } }
      }
    }
  },
  components: {
    securitySchemes: {
      ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'x-api-key' }
    }
  }
};

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

async function start() {
  await db.initDatabase();
  if (!process.env.DATABASE_URL) {
    const samples = [
      { firstName: 'Paul', lastName: 'Martin', email: 'paul.martin@example.fr', password: 'CycloFix2026' },
      { firstName: 'Nora', lastName: 'Benali', email: 'nora@example.fr', password: 'Atelier2026' }
    ];
    for (const sample of samples) {
      if (await db.findUserByEmail(sample.email)) continue;
      const passwordHash = await bcrypt.hash(sample.password, 12);
      await db.createUser({
        firstName: sample.firstName,
        lastName: sample.lastName,
        email: sample.email,
        passwordHash
      });
    }
  }
  app.listen(port, () => {
    console.log(`Cyclo'Fix disponible sur http://localhost:${port}`);
  });
}

if (require.main === module) start();
module.exports = app;
