export interface CloudflareConfigParams {
  workerUrl: string;
  pagesUrl: string;
  d1DatabaseName: string;
  d1DatabaseId: string;
  googleClientIdExample: string;
}

export interface ProjectTemplateFile {
  id: string;
  path: string;
  label: string;
  language: 'toml' | 'sql' | 'ts' | 'tsx' | 'json' | 'md';
  descriptionEn: string;
  descriptionHi: string;
  content: string;
}

export function buildCloudflareTemplates(cfg: CloudflareConfigParams): ProjectTemplateFile[] {
  const cleanWorkerUrl = cfg.workerUrl.replace(/\/+$/, '');
  const cleanPagesUrl = cfg.pagesUrl.replace(/\/+$/, '');
  const dbName = cfg.d1DatabaseName.trim() || 'google-auth-db';
  const dbId = cfg.d1DatabaseId.trim() || 'REPLACE_WITH_YOUR_D1_DATABASE_ID';
  const clientId = cfg.googleClientIdExample.trim() || 'YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com';

  const wranglerToml = `name = "google-auth-worker"
main = "src/index.ts"
compatibility_date = "2025-02-01"

[vars]
# Public values can live in wrangler.toml
GOOGLE_CLIENT_ID = "${clientId}"
PAGES_URL = "${cleanPagesUrl}"
WORKER_URL = "${cleanWorkerUrl}"

# Bind your Cloudflare D1 SQLite database
[[d1_databases]]
binding = "DB"
database_name = "${dbName}"
database_id = "${dbId}"

# IMPORTANT: Never put GOOGLE_CLIENT_SECRET here!
# Run this command in terminal instead:
# npx wrangler secret put GOOGLE_CLIENT_SECRET
`;

  const schemaSql = `-- Run locally:  npx wrangler d1 execute ${dbName} --local --file=./schema.sql
-- Run remotely: npx wrangler d1 execute ${dbName} --remote --file=./schema.sql

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  google_id TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  picture TEXT,
  created_at TEXT NOT NULL,
  last_login_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- Short-lived PKCE + CSRF state storage across stateless Worker isolates
CREATE TABLE IF NOT EXISTS oauth_states (
  state TEXT PRIMARY KEY,
  code_verifier TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_oauth_states_expires ON oauth_states(expires_at);
`;

  const workerIndexTs = `export interface Env {
  DB: D1Database;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string; // Stored via: npx wrangler secret put GOOGLE_CLIENT_SECRET
  PAGES_URL: string;
  WORKER_URL: string;
}

interface GoogleTokenResponse {
  access_token: string;
  expires_in: number;
  id_token?: string;
  token_type: string;
}

interface GoogleUserInfo {
  id: string;
  email: string;
  name: string;
  picture?: string;
}

const SESSION_COOKIE = 'app_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
}

async function createCodeChallenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return base64Url(new Uint8Array(digest));
}

function corsHeaders(env: Env, request: Request): Record<string, string> {
  const origin = request.headers.get('Origin') || '';
  const allowedOrigin = origin === env.PAGES_URL ? env.PAGES_URL : env.PAGES_URL;
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function json(data: unknown, status: number, env: Env, request: Request, extraHeaders?: Record<string, string>) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeaders(env, request),
      ...extraHeaders,
    },
  });
}

function getCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Handle CORS preflight from Cloudflare Pages
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(env, request) });
    }

    // 1) Start Google Login: redirect user to Google with PKCE + state
    if (url.pathname === '/auth/login' && request.method === 'GET') {
      const state = base64Url(crypto.getRandomValues(new Uint8Array(24)));
      const codeVerifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
      const codeChallenge = await createCodeChallenge(codeVerifier);
      const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

      await env.DB.prepare(
        'INSERT INTO oauth_states (state, code_verifier, expires_at) VALUES (?, ?, ?)'
      )
        .bind(state, codeVerifier, expiresAt)
        .run();

      const redirectUri = \`\${env.WORKER_URL}/auth/callback\`;
      const googleAuthUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      googleAuthUrl.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
      googleAuthUrl.searchParams.set('redirect_uri', redirectUri);
      googleAuthUrl.searchParams.set('response_type', 'code');
      googleAuthUrl.searchParams.set('scope', 'openid email profile');
      googleAuthUrl.searchParams.set('state', state);
      googleAuthUrl.searchParams.set('code_challenge', codeChallenge);
      googleAuthUrl.searchParams.set('code_challenge_method', 'S256');
      googleAuthUrl.searchParams.set('prompt', 'select_account');

      return Response.redirect(googleAuthUrl.toString(), 302);
    }

    // 2) Google Callback: verify state, exchange code using GOOGLE_CLIENT_SECRET, save user + session in D1
    if ((url.pathname === '/auth/callback' || url.pathname === '/auth/callback/') && request.method === 'GET') {
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      const error = url.searchParams.get('error');

      if (error || !code || !state) {
        return Response.redirect(\`\${env.PAGES_URL}/?auth_error=access_denied\`, 302);
      }

      const stateRow = await env.DB.prepare(
        'SELECT state, code_verifier, expires_at FROM oauth_states WHERE state = ?'
      )
        .bind(state)
        .first<{ state: string; code_verifier: string; expires_at: number }>();

      // Always delete state immediately (one-time use)
      await env.DB.prepare('DELETE FROM oauth_states WHERE state = ?').bind(state).run();

      if (!stateRow || Date.now() > stateRow.expires_at) {
        return Response.redirect(\`\${env.PAGES_URL}/?auth_error=invalid_state\`, 302);
      }

      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET,
          redirect_uri: \`\${env.WORKER_URL}/auth/callback\`,
          grant_type: 'authorization_code',
          code_verifier: stateRow.code_verifier,
        }),
      });

      if (!tokenRes.ok) {
        return Response.redirect(\`\${env.PAGES_URL}/?auth_error=token_exchange_failed\`, 302);
      }

      const tokens = (await tokenRes.json()) as GoogleTokenResponse;
      const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: \`Bearer \${tokens.access_token}\` },
      });

      if (!profileRes.ok) {
        return Response.redirect(\`\${env.PAGES_URL}/?auth_error=userinfo_failed\`, 302);
      }

      const profile = (await profileRes.json()) as GoogleUserInfo;
      const nowIso = new Date().toISOString();
      const userId = crypto.randomUUID();

      await env.DB.prepare(\`
        INSERT INTO users (id, google_id, email, name, picture, created_at, last_login_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(google_id) DO UPDATE SET
          email = excluded.email,
          name = excluded.name,
          picture = excluded.picture,
          last_login_at = excluded.last_login_at
      \`)
        .bind(userId, profile.id, profile.email, profile.name, profile.picture || '', nowIso, nowIso)
        .run();

      const savedUser = await env.DB.prepare('SELECT id FROM users WHERE google_id = ?')
        .bind(profile.id)
        .first<{ id: string }>();

      const sessionId = base64Url(crypto.getRandomValues(new Uint8Array(32)));
      const expiresIso = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();

      await env.DB.prepare(
        'INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
      )
        .bind(sessionId, savedUser!.id, expiresIso, nowIso)
        .run();

      // Use SameSite=None; Secure when Pages (*.pages.dev) & Worker (*.workers.dev) are on different domains.
      // If both share your custom domain (e.g. app.site.com & api.site.com), you can use SameSite=Lax.
      const cookie = \`\${SESSION_COOKIE}=\${encodeURIComponent(sessionId)}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=\${SESSION_TTL_SECONDS}\`;

      return new Response(null, {
        status: 302,
        headers: {
          Location: env.PAGES_URL,
          'Set-Cookie': cookie,
        },
      });
    }

    // 3) Current User: check D1 session and return profile
    if (url.pathname === '/api/me' && request.method === 'GET') {
      const sessionId = getCookie(request, SESSION_COOKIE);
      if (!sessionId) {
        return json({ authenticated: false }, 401, env, request);
      }

      const row = await env.DB.prepare(\`
        SELECT u.id, u.google_id, u.email, u.name, u.picture, u.last_login_at, s.expires_at
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.id = ?
      \`)
        .bind(sessionId)
        .first<{
          id: string;
          google_id: string;
          email: string;
          name: string;
          picture: string;
          last_login_at: string;
          expires_at: string;
        }>();

      if (!row || Date.now() > Date.parse(row.expires_at)) {
        return json({ authenticated: false }, 401, env, request);
      }

      return json({ authenticated: true, user: row }, 200, env, request);
    }

    // 4) Logout: delete session from D1 and clear cookie
    if (url.pathname === '/api/logout' && request.method === 'POST') {
      const sessionId = getCookie(request, SESSION_COOKIE);
      if (sessionId) {
        await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(sessionId).run();
      }
      return json(
        { ok: true },
        200,
        env,
        request,
        {
          'Set-Cookie': \`\${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0\`,
        }
      );
    }

    return json({ error: 'Not found' }, 404, env, request);
  },
};
`;

  const pagesAppTsx = `import { useEffect, useState } from 'react';

const WORKER_URL = import.meta.env.VITE_WORKER_URL || '${cleanWorkerUrl}';

interface User {
  id: string;
  google_id: string;
  email: string;
  name: string;
  picture?: string;
  last_login_at: string;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authError = params.get('auth_error');
    if (authError) {
      setError(\`Google login failed: \${authError}\`);
    }

    fetch(\`\${WORKER_URL}/api/me\`, { credentials: 'include' })
      .then(async (res) => {
        if (!res.ok) return null;
        const data = await res.json();
        return data.user as User;
      })
      .then((u) => setUser(u))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const handleGoogleLogin = () => {
    // Full-page redirect to Cloudflare Worker /auth/login
    window.location.href = \`\${WORKER_URL}/auth/login\`;
  };

  const handleLogout = async () => {
    await fetch(\`\${WORKER_URL}/api/logout\`, {
      method: 'POST',
      credentials: 'include',
    });
    setUser(null);
  };

  if (loading) return <div style={{ padding: 40 }}>Checking session...</div>;

  return (
    <main style={{ maxWidth: 460, margin: '64px auto', fontFamily: 'system-ui, sans-serif' }}>
      <h1>Cloudflare Pages + Google Auth</h1>
      {error && <p style={{ color: '#b91c1c' }}>{error}</p>}

      {user ? (
        <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: 20 }}>
          {user.picture && (
            <img
              src={user.picture}
              alt={user.name}
              referrerPolicy="no-referrer"
              style={{ width: 56, height: 56, borderRadius: '50%' }}
            />
          )}
          <h2>{user.name}</h2>
          <p>{user.email}</p>
          <button onClick={handleLogout}>Sign out</button>
        </div>
      ) : (
        <button onClick={handleGoogleLogin} style={{ padding: '12px 20px', cursor: 'pointer' }}>
          Continue with Google
        </button>
      )}
    </main>
  );
}
`;

  const workerPackageJson = `{
  "name": "google-auth-worker",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "dev": "wrangler dev",
    "deploy": "wrangler deploy"
  },
  "devDependencies": {
    "@cloudflare/workers-types": "^4.20250204.0",
    "typescript": "^5.7.3",
    "wrangler": "^3.108.0"
  }
}
`;

  const readmeMd = `# Google OAuth 2.0 on Cloudflare Pages + Workers + D1

## 1. Create D1 Database
\`\`\`bash
cd worker
npm install
npx wrangler d1 create ${dbName}
\`\`\`
Paste the returned \`database_id\` into \`wrangler.toml\`.

## 2. Create Tables in D1
\`\`\`bash
npx wrangler d1 execute ${dbName} --remote --file=./schema.sql
\`\`\`

## 3. Add Google OAuth Secret to Cloudflare Worker
Never commit \`GOOGLE_CLIENT_SECRET\` to \`wrangler.toml\`. Store it securely using Wrangler:
\`\`\`bash
npx wrangler secret put GOOGLE_CLIENT_SECRET
\`\`\`

## 4. Configure Google Cloud Console
In Google Cloud Console -> APIs & Services -> Credentials -> OAuth 2.0 Client ID:
- Authorized JavaScript origins: \`${cleanPagesUrl}\`
- Authorized redirect URIs: \`${cleanWorkerUrl}/auth/callback\`

## 5. Deploy Worker & Pages
\`\`\`bash
npx wrangler deploy
\`\`\`
Set \`VITE_WORKER_URL=${cleanWorkerUrl}\` in your Cloudflare Pages project settings and deploy \`pages/\`.
`;

  return [
    {
      id: 'wrangler',
      path: 'worker/wrangler.toml',
      label: 'wrangler.toml',
      language: 'toml',
      descriptionEn: 'Configures your Worker name, D1 database binding (DB), and public vars (never secrets).',
      descriptionHi: 'Isme Worker ka naam, D1 database binding (DB), aur public variables (Client ID, URLs) rakhte hain. Secret yahan kabhi mat likhna!',
      content: wranglerToml,
    },
    {
      id: 'schema',
      path: 'worker/schema.sql',
      label: 'schema.sql',
      language: 'sql',
      descriptionEn: 'Creates the users, sessions, and short-lived PKCE oauth_states tables inside Cloudflare D1.',
      descriptionHi: 'Yeh SQL file Cloudflare D1 mein 3 tables banati hai: users (Google profile), sessions (login cookie), aur oauth_states (PKCE security).',
      content: schemaSql,
    },
    {
      id: 'worker-index',
      path: 'worker/src/index.ts',
      label: 'worker/src/index.ts',
      language: 'ts',
      descriptionEn: 'Complete zero-dependency Cloudflare Worker handling /auth/login, /auth/callback, /api/me, and /api/logout.',
      descriptionHi: 'Yeh main Worker code hai jo Google se code exchange karta hai, secret use karta hai, aur D1 mein user + session save karta hai.',
      content: workerIndexTs,
    },
    {
      id: 'pages-app',
      path: 'pages/src/App.tsx',
      label: 'pages/src/App.tsx',
      language: 'tsx',
      descriptionEn: 'React frontend hosted on Cloudflare Pages that redirects to Worker /auth/login and loads /api/me.',
      descriptionHi: 'Yeh Cloudflare Pages ka React frontend hai jo credentials: "include" ke saath Worker se logged-in user fetch karta hai.',
      content: pagesAppTsx,
    },
    {
      id: 'worker-pkg',
      path: 'worker/package.json',
      label: 'worker/package.json',
      language: 'json',
      descriptionEn: 'Wrangler CLI and Cloudflare Workers TypeScript type definitions.',
      descriptionHi: 'Worker deploy aur local dev karne ke liye Wrangler dependencies.',
      content: workerPackageJson,
    },
    {
      id: 'readme',
      path: 'README.md',
      label: 'README.md',
      language: 'md',
      descriptionEn: 'Quickstart CLI commands for D1 creation, secret setup, and deployment.',
      descriptionHi: 'Terminal mein chalane wale saare exact commands ek jagah.',
      content: readmeMd,
    },
  ];
}
