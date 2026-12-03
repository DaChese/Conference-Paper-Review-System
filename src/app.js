/*
 * Purpose: connect the routes, login sessions, and role checks for the app.
 */

import express from 'express';
import session from 'express-session';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadUser, requireUser, requireRole, csrfProtection } from './middleware/auth.js';
import { hashPassword, verifyPassword } from './services/passwords.js';
import { createConference } from './services/conferences.js';
import { authorRoutes } from './routes/author.js';
import { reviewerRoutes } from './routes/reviewer.js';
import { chairRoutes } from './routes/chair.js';

const publicDirectory = fileURLToPath(new URL('../public/', import.meta.url));
// We still check a hash when the username is missing, so that case does not skip the expensive password step.
const dummyHash = hashPassword(randomBytes(24).toString('hex'));

export function createApp(db, options = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Trust only the configured proxy hops, so hosted HTTPS can issue secure cookies.
  app.set('trust proxy', options.trustProxy ?? 0);
  app.use(
    options.production
      ? helmet()
      : helmet({
          strictTransportSecurity: false,
          contentSecurityPolicy: { directives: { 'upgrade-insecure-requests': null } },
        }),
  );
  // Railway readiness should not create sessions or depend on a browser cookie.
  app.get('/health', (_request, response) => {
    response.set('Cache-Control', 'no-store');
    try {
      db.prepare('SELECT count(*) FROM _Migration').get();
      options.store?.db?.prepare('SELECT count(*) FROM Session').get();
      response.json({ status: 'ok', database: 'connected' });
    } catch {
      response.status(503).json({ status: 'unavailable' });
    }
  });
  app.use(express.json({ limit: '16kb' }));
  // The browser gets a session ID. The account and session details stay on the server.
  app.use(
    session({
      name: 'cprs.sid',
      secret: options.secret || randomBytes(48).toString('hex'),
      store: options.store,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: options.secureCookie || false,
        maxAge: 8 * 60 * 60 * 1000,
      },
    }),
  );
  app.use(loadUser(db));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  // The page needs this token before it can send a login, logout, or setup request.
  app.get('/api/auth/session', (req, res) => {
    req.session.csrf ||= randomBytes(32).toString('hex');
    res.json({ user: req.user || null, csrf: req.session.csrf });
  });
  app.use('/api', csrfProtection);
  app.post(
    '/api/auth/login',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 20,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'Too many login attempts. Try again in 15 minutes.' },
    }),
    async (req, res, next) => {
      try {
        const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
        const account = db
          .prepare('SELECT username, password_hash FROM Account WHERE username = ?')
          .get(username);
        const valid = await verifyPassword(
          req.body?.password,
          account?.password_hash || (await dummyHash),
        );
        if (!account || !valid)
          return res.status(401).json({ error: 'Invalid username or password.' });
        // Start a new session after login so the old session ID cannot become the signed-in session.
        await new Promise((resolve, reject) =>
          req.session.regenerate((error) => (error ? reject(error) : resolve())),
        );
        req.session.username = account.username;
        req.session.csrf = randomBytes(32).toString('hex');
        await new Promise((resolve, reject) =>
          req.session.save((error) => (error ? reject(error) : resolve())),
        );
        res.json({ message: 'Logged in successfully.', csrf: req.session.csrf });
      } catch (error) {
        next(error);
      }
    },
  );
  app.post('/api/auth/logout', requireUser, (req, res, next) => {
    // Removing the server session also stops someone from reusing the old cookie.
    req.session.destroy((error) => {
      if (error) return next(error);
      res.clearCookie('cprs.sid', {
        httpOnly: true,
        sameSite: 'lax',
        secure: options.secureCookie || false,
      });
      res.json({ message: 'You have been logged out.' });
    });
  });
  // Put the role check before the admin routes so every route below it gets the same protection.
  app.use('/api/admin', requireRole('Administrator'));
  app.get('/api/admin/conferences', (_req, res) =>
    res.json({
      conferences: db
        .prepare(
          `SELECT c.*, a.first_name, a.last_name
    FROM Conference c JOIN Account a ON a.username = c.chair_username ORDER BY c.conference_id DESC`,
        )
        .all(),
    }),
  );
  app.post('/api/admin/conferences', async (req, res, next) => {
    try {
      res.status(201).json(await createConference(db, req.body));
    } catch (error) {
      next(error);
    }
  });
  for (const [prefix, role] of [
    ['author', 'Author'],
    ['reviewer', 'Reviewer'],
    ['chair', 'Program Chair'],
  ]) {
    app.use(`/api/${prefix}`, requireRole(role));
  }
  app.use('/api/author', authorRoutes(db, options));
  app.use('/api/reviewer', reviewerRoutes(db, options));
  app.use('/api/chair', chairRoutes(db, options));
  app.get('/chair', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!req.user) return res.redirect('/');
    if (!req.user.roles.includes('Program Chair'))
      return res.status(403).send('Access denied. Program Chair role is required.');
    res.sendFile('pages/chair.html', { root: publicDirectory });
  });
  app.get('/reviewer', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!req.user) return res.redirect('/');
    if (!req.user.roles.includes('Reviewer'))
      return res.status(403).send('Access denied. Reviewer role is required.');
    res.sendFile('pages/reviewer.html', { root: publicDirectory });
  });
  app.get('/author', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!req.user) return res.redirect('/');
    if (!req.user.roles.includes('Author'))
      return res.status(403).send('Access denied. Author role is required.');
    res.sendFile('pages/author.html', { root: publicDirectory });
  });
  app.get('/admin', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!req.user) return res.redirect('/');
    if (!req.user.roles.includes('Administrator'))
      return res.status(403).send('Access denied. Administrator role is required.');
    res.sendFile('pages/admin.html', { root: publicDirectory });
  });
  app.get('/account', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!req.user) return res.redirect('/');
    res.sendFile('pages/account.html', { root: publicDirectory });
  });
  app.get('/', (_req, res) => res.sendFile('index.html', { root: publicDirectory }));
  // Only these asset folders are public. The protected HTML pages go through their own access checks.
  for (const folder of ['css', 'js', 'assets'])
    app.use(`/${folder}`, express.static(`${publicDirectory}/${folder}`));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'This feature is not available.' }));
  app.use((error, _req, res, _next) => {
    // Field errors help the user fix the form. Internal database errors stay out of the response.
    const status = error.publicMessage
      ? error.status
      : error.status === 400
        ? 400
        : error.type === 'entity.too.large'
          ? 413
          : 500;
    res.status(status).json({
      error:
        error.publicMessage || status === 400
          ? error.message
          : status === 413
            ? 'Request is too large.'
            : 'Unable to save your request. Please try again.',
      fields: error.fields,
    });
  });
  return app;
}
