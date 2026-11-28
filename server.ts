import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import express from 'express';
import type {Request, Response} from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const OAUTH_STATE_TTL_MS = 1000 * 60 * 10; // 10 minutes
const SESSION_COOKIE_NAME = 'cf_auth_lab_session';

// Server-only signing key (never exposed to client or .env.example)
const SIGNING_KEY = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

interface D1UserRow {
  id: string;
  google_id: string;
  email: string;
  name: string;
  picture: string;
  created_at: string;
  last_login_at: string;
  source: 'google_live' | 'sandbox_sim';
}

interface D1SessionRow {
  id: string;
  user_id: string;
  expires_at: string;
  created_at: string;
  auth_mode: 'google_live' | 'sandbox_sim';
}

interface OAuthTraceEntry {
  id: string;
  timestamp: string;
  sql: string;
  paramsPreview: string[];
  operation: string;
  rowsAffected: number;
}

interface PendingOAuthState {
  state: string;
  codeVerifier: string;
  redirectUri: string;
  createdAt: number;
}

// In-memory D1 relational mirror simulating Cloudflare D1 SQLite tables
const usersTable = new Map<string, D1UserRow>(); // keyed by google_id
const sessionsTable = new Map<string, D1SessionRow>(); // keyed by session id
const pendingStates = new Map<string, PendingOAuthState>();
const sqlTraceLog: OAuthTraceEntry[] = [];

function seedDemoUsers() {
  if (usersTable.size > 0) return;
  const now = new Date().toISOString();
  const sampleUser: D1UserRow = {
    id: 'usr_demo_01',
    google_id: '108294019283746501928',
    email: 'ananya.dev@example.com',
    name: 'Ananya Sharma',
    picture: '/src/assets/images/avatar_learner_one_1795857262185.jpg',
    created_at: now,
    last_login_at: now,
    source: 'sandbox_sim',
  };
  usersTable.set(sampleUser.google_id, sampleUser);
  recordSqlTrace(
    'SEED',
    'INSERT INTO users (id, google_id, email, name, picture, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [sampleUser.id, sampleUser.google_id, sampleUser.email, sampleUser.name, '[avatar]', now, now],
    1
  );
}

function recordSqlTrace(
  operation: string,
  sql: string,
  paramsPreview: string[],
  rowsAffected: number
) {
  sqlTraceLog.unshift({
    id: `sql_${crypto.randomBytes(4).toString('hex')}`,
    timestamp: new Date().toISOString(),
    operation,
    sql,
    paramsPreview,
    rowsAffected,
  });
  if (sqlTraceLog.length > 25) {
    sqlTraceLog.length = 25;
  }
}

function getAppUrl(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && configured !== 'MY_APP_URL') {
    return configured.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`.replace(/\/+$/, '');
}

function base64UrlEncode(buffer: Buffer): string {
  return buffer
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function signSessionId(sessionId: string): string {
  const sig = crypto.createHmac('sha256', SIGNING_KEY).update(sessionId).digest('hex');
  return `${sessionId}.${sig}`;
}

function verifySignedToken(token: string | undefined | null): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [sessionId, sig] = parts;
  if (!sessionId || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SIGNING_KEY).update(sessionId).digest('hex');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  return sessionId;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

function extractSessionFromRequest(req: Request): {
  session: D1SessionRow;
  user: D1UserRow;
} | null {
  const authHeader = req.headers.authorization;
  let rawToken: string | undefined;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    rawToken = authHeader.slice('Bearer '.length).trim();
  }
  if (!rawToken) {
    const cookies = parseCookies(req.headers.cookie);
    rawToken = cookies[SESSION_COOKIE_NAME];
  }

  const sessionId = verifySignedToken(rawToken);
  if (!sessionId) return null;

  const session = sessionsTable.get(sessionId);
  if (!session) return null;

  if (Date.now() > Date.parse(session.expires_at)) {
    sessionsTable.delete(sessionId);
    return null;
  }

  let matchedUser: D1UserRow | undefined;
  for (const user of usersTable.values()) {
    if (user.id === session.user_id) {
      matchedUser = user;
      break;
    }
  }
  if (!matchedUser) return null;

  return {session, user: matchedUser};
}

function upsertUserAndCreateSession(params: {
  googleId: string;
  email: string;
  name: string;
  picture: string;
  mode: 'google_live' | 'sandbox_sim';
}): {user: D1UserRow; session: D1SessionRow; signedToken: string} {
  const now = new Date().toISOString();
  const existing = usersTable.get(params.googleId);

  const user: D1UserRow = existing
    ? {
        ...existing,
        email: params.email,
        name: params.name,
        picture: params.picture,
        last_login_at: now,
        source: params.mode,
      }
    : {
        id: `usr_${crypto.randomBytes(6).toString('hex')}`,
        google_id: params.googleId,
        email: params.email,
        name: params.name,
        picture: params.picture,
        created_at: now,
        last_login_at: now,
        source: params.mode,
      };

  usersTable.set(user.google_id, user);
  recordSqlTrace(
    'UPSERT_USER',
    `INSERT INTO users (id, google_id, email, name, picture, created_at, last_login_at)
VALUES (?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(google_id) DO UPDATE SET
  email = excluded.email,
  name = excluded.name,
  picture = excluded.picture,
  last_login_at = excluded.last_login_at;`,
    [user.id, user.google_id, user.email, user.name, '[avatar_url]', user.created_at, now],
    1
  );

  const sessionId = `sess_${crypto.randomBytes(16).toString('hex')}`;
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const session: D1SessionRow = {
    id: sessionId,
    user_id: user.id,
    expires_at: expiresAt,
    created_at: now,
    auth_mode: params.mode,
  };
  sessionsTable.set(sessionId, session);

  recordSqlTrace(
    'CREATE_SESSION',
    'INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?);',
    [`${sessionId.slice(0, 10)}...${sessionId.slice(-4)}`, user.id, expiresAt, now],
    1
  );

  return {
    user,
    session,
    signedToken: signSessionId(sessionId),
  };
}

function maskSessionId(id: string): string {
  if (id.length <= 14) return id;
  return `${id.slice(0, 10)}...${id.slice(-4)}`;
}

function cleanupExpiredStates() {
  const now = Date.now();
  for (const [key, item] of pendingStates.entries()) {
    if (now - item.createdAt > OAUTH_STATE_TTL_MS) {
      pendingStates.delete(key);
    }
  }
}

async function startServer() {
  seedDemoUsers();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({limit: '64kb'}));

  // Verify Origin matches Host on cookie/state-changing requests when Origin is present
  app.use('/api', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const origin = req.headers.origin;
      const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
      if (origin && host) {
        try {
          const originHost = new URL(origin).host;
          if (originHost !== host) {
            res.status(403).json({error: 'ORIGIN_MISMATCH'});
            return;
          }
        } catch {
          res.status(403).json({error: 'INVALID_ORIGIN'});
          return;
        }
      }
    }
    next();
  });

  app.get('/api/config', (req: Request, res: Response) => {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || '';
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || '';
    const googleConfigured = Boolean(clientId && clientSecret);
    const appUrl = getAppUrl(req);

    res.json({
      googleConfigured,
      clientIdMasked: clientId ? `${clientId.slice(0, 12)}...${clientId.slice(-16)}` : null,
      appUrl,
      callbackUrl: `${appUrl}/auth/callback`,
    });
  });

  // Step 1 of Live Google OAuth: Generate PKCE + State and return Google's Authorization URL
  app.get('/api/auth/url', (req: Request, res: Response) => {
    cleanupExpiredStates();
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();

    if (!clientId || !clientSecret) {
      res.status(400).json({
        error: 'GOOGLE_NOT_CONFIGURED',
        message:
          'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not configured in server environment secrets.',
      });
      return;
    }

    const redirectUri = `${getAppUrl(req)}/auth/callback`;
    const state = crypto.randomBytes(24).toString('hex');
    const codeVerifier = base64UrlEncode(crypto.randomBytes(32));
    const codeChallenge = base64UrlEncode(
      crypto.createHash('sha256').update(codeVerifier).digest()
    );

    pendingStates.set(state, {
      state,
      codeVerifier,
      redirectUri,
      createdAt: Date.now(),
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      access_type: 'online',
      prompt: 'select_account',
    });

    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
    res.json({url: authUrl, redirectUri});
  });

  // Step 2 of Live Google OAuth: Handle callback inside popup and postMessage back to opener
  const handleOAuthCallback = async (req: Request, res: Response) => {
    cleanupExpiredStates();
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';

    if (oauthError) {
      res.status(400).send(renderPopupCloseHtml({ok: false, error: 'Google sign-in was cancelled or denied.'}));
      return;
    }

    if (!code || !state) {
      res.status(400).send(renderPopupCloseHtml({ok: false, error: 'Missing authorization code or state.'}));
      return;
    }

    const pending = pendingStates.get(state);
    if (!pending) {
      res.status(400).send(renderPopupCloseHtml({ok: false, error: 'Invalid or expired OAuth state.'}));
      return;
    }
    // Single-use state deletion prevents replay attacks
    pendingStates.delete(state);

    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      res.status(500).send(renderPopupCloseHtml({ok: false, error: 'Server OAuth credentials missing.'}));
      return;
    }

    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded'},
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: pending.redirectUri,
          grant_type: 'authorization_code',
          code_verifier: pending.codeVerifier,
        }),
      });

      if (!tokenRes.ok) {
        const errText = await tokenRes.text();
        console.error('Google token exchange failed:', tokenRes.status, errText);
        res
          .status(400)
          .send(renderPopupCloseHtml({ok: false, error: 'Google token exchange failed. Verify Redirect URI.'}));
        return;
      }

      const tokenData = (await tokenRes.json()) as {access_token?: string};
      if (!tokenData.access_token) {
        res.status(400).send(renderPopupCloseHtml({ok: false, error: 'No access token returned by Google.'}));
        return;
      }

      const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: {Authorization: `Bearer ${tokenData.access_token}`},
      });

      if (!userRes.ok) {
        res.status(400).send(renderPopupCloseHtml({ok: false, error: 'Failed to fetch Google user profile.'}));
        return;
      }

      const googleUser = (await userRes.json()) as {
        id?: string;
        email?: string;
        name?: string;
        picture?: string;
      };

      if (!googleUser.id || !googleUser.email) {
        res.status(400).send(renderPopupCloseHtml({ok: false, error: 'Incomplete profile returned by Google.'}));
        return;
      }

      const {signedToken} = upsertUserAndCreateSession({
        googleId: String(googleUser.id),
        email: String(googleUser.email),
        name: String(googleUser.name || googleUser.email.split('@')[0]),
        picture: String(googleUser.picture || '/src/assets/images/avatar_learner_one_1795857262185.jpg'),
        mode: 'google_live',
      });

      res.cookie(SESSION_COOKIE_NAME, signedToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        maxAge: SESSION_TTL_MS,
        path: '/',
      });

      res.send(renderPopupCloseHtml({ok: true, token: signedToken}));
    } catch (err) {
      console.error('OAuth callback error:', err);
      res.status(500).send(renderPopupCloseHtml({ok: false, error: 'Unexpected OAuth callback error.'}));
    }
  };

  app.get('/auth/callback', handleOAuthCallback);
  app.get('/auth/callback/', handleOAuthCallback);

  // Interactive Sandbox Login: Simulates the exact Cloudflare Worker + D1 upsert without needing live GCP keys
  app.post('/api/sandbox/login', (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const rawName = typeof body.name === 'string' ? body.name.trim() : '';
    const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const rawPicture = typeof body.picture === 'string' ? body.picture.trim() : '';

    if (!rawName || rawName.length > 80) {
      res.status(400).json({error: 'INVALID_NAME', message: 'Please provide a valid display name (1–80 chars).'});
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!rawEmail || rawEmail.length > 120 || !emailRegex.test(rawEmail)) {
      res.status(400).json({error: 'INVALID_EMAIL', message: 'Please provide a valid email address.'});
      return;
    }

    const allowedPictures = new Set([
      '/src/assets/images/avatar_learner_one_1795857262185.jpg',
      '/src/assets/images/avatar_learner_two_1795857262251.jpg',
    ]);
    const safePicture = allowedPictures.has(rawPicture)
      ? rawPicture
      : '/src/assets/images/avatar_learner_one_1795857262185.jpg';

    // Deterministic synthetic Google ID per email so repeated logins trigger ON CONFLICT DO UPDATE in D1
    const syntheticGoogleId = BigInt(
      '0x' + crypto.createHash('sha256').update(rawEmail).digest('hex').slice(0, 16)
    )
      .toString()
      .slice(0, 21);

    const {user, session, signedToken} = upsertUserAndCreateSession({
      googleId: syntheticGoogleId,
      email: rawEmail,
      name: rawName,
      picture: safePicture,
      mode: 'sandbox_sim',
    });

    res.cookie(SESSION_COOKIE_NAME, signedToken, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      maxAge: SESSION_TTL_MS,
      path: '/',
    });

    res.json({
      user,
      session: {
        ...session,
        idMasked: maskSessionId(session.id),
      },
      token: signedToken,
    });
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    const auth = extractSessionFromRequest(req);
    if (!auth) {
      res.status(401).json({authenticated: false});
      return;
    }

    res.json({
      authenticated: true,
      user: auth.user,
      session: {
        idMasked: maskSessionId(auth.session.id),
        expires_at: auth.session.expires_at,
        created_at: auth.session.created_at,
        auth_mode: auth.session.auth_mode,
      },
    });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const auth = extractSessionFromRequest(req);
    if (auth) {
      sessionsTable.delete(auth.session.id);
      recordSqlTrace(
        'DELETE_SESSION',
        'DELETE FROM sessions WHERE id = ?;',
        [maskSessionId(auth.session.id)],
        1
      );
    }
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/',
    });
    res.json({ok: true});
  });

  app.get('/api/d1/inspect', (req: Request, res: Response) => {
    const auth = extractSessionFromRequest(req);
    const activeSessionId = auth?.session.id ?? null;

    const users = Array.from(usersTable.values()).sort((a, b) =>
      b.last_login_at.localeCompare(a.last_login_at)
    );

    const sessions = Array.from(sessionsTable.values())
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((s) => ({
        idMasked: maskSessionId(s.id),
        user_id: s.user_id,
        expires_at: s.expires_at,
        created_at: s.created_at,
        auth_mode: s.auth_mode,
        isCurrent: s.id === activeSessionId,
      }));

    res.json({
      users,
      sessions,
      sqlTrace: sqlTraceLog,
    });
  });

  app.post('/api/d1/reset', (_req: Request, res: Response) => {
    usersTable.clear();
    sessionsTable.clear();
    sqlTraceLog.length = 0;
    seedDemoUsers();
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/',
    });
    res.json({ok: true});
  });

  // Vite middleware in dev, static serving in production
  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cloudflare Auth Lab server listening on http://0.0.0.0:${PORT}`);
  });
}

function renderPopupCloseHtml(payload: {ok: boolean; token?: string; error?: string}): string {
  const safePayload = JSON.stringify({
    type: payload.ok ? 'OAUTH_AUTH_SUCCESS' : 'OAUTH_AUTH_ERROR',
    token: payload.token || null,
    error: payload.error || null,
  }).replace(/</g, '\\u003c');

  const statusText = payload.ok
    ? 'Google sign-in verified. Returning to Cloudflare Auth Lab...'
    : payload.error || 'Authentication failed.';

  const safeStatusHtml = statusText
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Google OAuth Callback</title>
    <style>
      body { font-family: system-ui, sans-serif; background: #f8fafc; color: #0f172a; display: grid; place-items: center; min-height: 100vh; margin: 0; }
      .box { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px 28px; max-width: 420px; text-align: center; }
    </style>
  </head>
  <body>
    <div class="box">
      <p>${safeStatusHtml}</p>
    </div>
    <script>
      (function() {
        var msg = ${safePayload};
        if (window.opener) {
          window.opener.postMessage(msg, '*');
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
  </body>
</html>`;
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
