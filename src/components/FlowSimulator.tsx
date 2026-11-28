import {useEffect, useState} from 'react';
import {ArrowRight, ChevronLeft, ChevronRight, Pause, Play, RotateCcw} from 'lucide-react';
import type {Lang} from '../types/auth';

interface FlowSimulatorProps {
  lang: Lang;
}

interface FlowStep {
  index: number;
  titleEn: string;
  titleHi: string;
  from: 'pages' | 'worker' | 'google' | 'd1';
  to: 'pages' | 'worker' | 'google' | 'd1';
  secretNoteEn: string;
  secretNoteHi: string;
  explanationEn: string;
  explanationHi: string;
  payloadTitle: string;
  payload: string;
  pitfallEn: string;
  pitfallHi: string;
}

const FLOW_STEPS: FlowStep[] = [
  {
    index: 1,
    titleEn: 'User clicks "Continue with Google" on Cloudflare Pages',
    titleHi: 'User Cloudflare Pages par "Continue with Google" click karta hai',
    from: 'pages',
    to: 'worker',
    secretNoteEn: 'No secrets on Pages',
    secretNoteHi: 'Pages par koi secret nahi hota',
    explanationEn:
      'Your React app hosted on Cloudflare Pages simply navigates the browser to your Worker endpoint (/auth/login). It never touches Client Secret or Google token APIs directly.',
    explanationHi:
      'Cloudflare Pages par chal raha React app browser ko bas Worker ke /auth/login route par bhejta hai. Frontend kabhi bhi Client Secret nahi dekhta.',
    payloadTitle: 'Browser Navigation (Pages -> Worker)',
    payload: `GET https://google-auth-worker.your-subdomain.workers.dev/auth/login`,
    pitfallEn:
      'Do not call fetch() on /auth/login because Google blocks cross-origin XHR redirects. Always use window.location.href or a popup.',
    pitfallHi:
      '/auth/login ko fetch() se call mat karna — full browser redirect (window.location.href) use karo warna CORS block hoga.',
  },
  {
    index: 2,
    titleEn: 'Worker creates PKCE + state, saves in D1, redirects to Google',
    titleHi: 'Worker PKCE aur state banata hai, D1 mein save karke Google par bhejta hai',
    from: 'worker',
    to: 'd1',
    secretNoteEn: 'Uses public GOOGLE_CLIENT_ID',
    secretNoteHi: 'Yahan sirf public GOOGLE_CLIENT_ID use hota hai',
    explanationEn:
      'Because Cloudflare Workers are stateless across edge locations, the Worker generates a random CSRF state and PKCE code_verifier, stores them in D1 oauth_states for 10 minutes, and sends the user to Google.',
    explanationHi:
      'Cloudflare Workers stateless hote hain, isliye Worker ek random state aur PKCE code_verifier banakar D1 ki oauth_states table mein rakhta hai aur user ko Google login page par redirect karta hai.',
    payloadTitle: 'D1 Write + Google Redirect URL',
    payload: `INSERT INTO oauth_states (state, code_verifier, expires_at)
VALUES ('9f3a8c...', 'kL2pQ9...', 1795857800000);

302 Location: https://accounts.google.com/o/oauth2/v2/auth
  ?client_id=YOUR_CLIENT_ID
  &redirect_uri=https://your-worker.workers.dev/auth/callback
  &response_type=code
  &scope=openid email profile
  &state=9f3a8c...
  &code_challenge=S256_HASH...`,
    pitfallEn:
      'The redirect_uri parameter MUST match the Authorized Redirect URI in Google Cloud Console character-for-character (including https:// and no extra trailing slash).',
    pitfallHi:
      'redirect_uri bilkul exact match honi chahiye jo Google Cloud Console mein daali hai — ek bhi slash ya http/https ka farq Error 400 dega.',
  },
  {
    index: 3,
    titleEn: 'User signs in on Google & approves consent',
    titleHi: 'User apna Google account select karke permission deta hai',
    from: 'google',
    to: 'worker',
    secretNoteEn: 'Google returns temporary code (1-time)',
    secretNoteHi: 'Google sirf temporary ?code= wapas bhejta hai',
    explanationEn:
      'After the user picks their Google account, Google redirects their browser back to your Worker /auth/callback with a one-time ?code= and the same ?state=.',
    explanationHi:
      'Google account select karne ke baad Google browser ko wapas tumhare Worker ke /auth/callback par bhejta hai ek temporary ?code= aur ?state= ke saath.',
    payloadTitle: 'Google Redirect Callback',
    payload: `GET https://your-worker.workers.dev/auth/callback
  ?code=4/0AeanS0b...
  &state=9f3a8c...`,
    pitfallEn:
      'Make sure Google Redirect URI points to your WORKER domain (/auth/callback), NOT your Pages frontend URL!',
    pitfallHi:
      'Dhyan rahe: Google Cloud Console mein Redirect URI Worker ka URL hona chahiye, Pages ka URL nahi!',
  },
  {
    index: 4,
    titleEn: 'Worker exchanges code using GOOGLE_CLIENT_SECRET',
    titleHi: 'Worker GOOGLE_CLIENT_SECRET use karke code ko access token mein badalta hai',
    from: 'worker',
    to: 'google',
    secretNoteEn: 'GOOGLE_CLIENT_SECRET stays server-side here!',
    secretNoteHi: 'GOOGLE_CLIENT_SECRET sirf yahin Worker ke andar use hota hai!',
    explanationEn:
      'Your Worker verifies state against D1 (and deletes it so it cannot be replayed), then sends a server-to-server POST to Google with env.GOOGLE_CLIENT_SECRET and code_verifier to get access_token and userinfo.',
    explanationHi:
      'Worker pehle D1 se state check karke delete karta hai, phir server-to-server POST request bhejta hai jisme env.GOOGLE_CLIENT_SECRET (jo wrangler secret put se dala tha) aur code_verifier hota hai.',
    payloadTitle: 'Server-to-Server Token & Profile Fetch',
    payload: `POST https://oauth2.googleapis.com/token
  code=4/0AeanS0b...
  client_id=env.GOOGLE_CLIENT_ID
  client_secret=env.GOOGLE_CLIENT_SECRET  <-- Secret!
  code_verifier=kL2pQ9...
  grant_type=authorization_code

-> GET https://www.googleapis.com/oauth2/v2/userinfo
   Authorization: Bearer ya29.a0AfH6...`,
    pitfallEn:
      'If you see "invalid_client", your GOOGLE_CLIENT_SECRET in Wrangler Secrets does not match Google Cloud Console or has trailing whitespace.',
    pitfallHi:
      'Agar "invalid_client" error aaye to samjho wrangler secret put GOOGLE_CLIENT_SECRET mein galat value ya extra space copy ho gaya hai.',
  },
  {
    index: 5,
    titleEn: 'Worker upserts user & creates session in Cloudflare D1',
    titleHi: 'Worker user aur session ko Cloudflare D1 mein save karta hai',
    from: 'worker',
    to: 'd1',
    secretNoteEn: 'Parameterized SQL via DB.prepare().bind()',
    secretNoteHi: 'SQL injection se bachne ke liye .bind() use hota hai',
    explanationEn:
      'Using Google’s unique profile.id, the Worker runs an ON CONFLICT(google_id) DO UPDATE query in D1 so returning users update cleanly, then inserts a cryptographic session ID valid for 7 days.',
    explanationHi:
      'Google se aayi unique profile.id ke basis par Worker D1 mein user ko insert ya update karta hai, aur ek random 7-din ka session row sessions table mein save karta hai.',
    payloadTitle: 'Cloudflare D1 Queries',
    payload: `INSERT INTO users (id, google_id, email, name, picture, created_at, last_login_at)
VALUES (?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(google_id) DO UPDATE SET
  email = excluded.email, name = excluded.name, last_login_at = excluded.last_login_at;

INSERT INTO sessions (id, user_id, expires_at, created_at)
VALUES (?, ?, ?, ?);`,
    pitfallEn:
      'Remember to run schema.sql with --remote flag before deploying (`wrangler d1 execute ... --remote --file=./schema.sql`), otherwise production D1 throws "no such table: users".',
    pitfallHi:
      'Deploy karne se pehle --remote flag ke saath schema.sql run karna mat bhulna, warna live Worker par "no such table: users" error aayega.',
  },
  {
    index: 6,
    titleEn: 'Worker sets HttpOnly cookie & redirects back to Pages',
    titleHi: 'Worker HttpOnly cookie set karke user ko wapas Pages par bhejta hai',
    from: 'worker',
    to: 'pages',
    secretNoteEn: 'HttpOnly; Secure; SameSite=None for cross-domain',
    secretNoteHi: 'Pages aur Workers alag domain par hon to SameSite=None zaroori hai',
    explanationEn:
      'The Worker returns a 302 redirect back to your Cloudflare Pages URL with an HttpOnly session cookie. Pages then fetches /api/me with credentials: "include" and renders the logged-in dashboard.',
    explanationHi:
      'Worker ek HttpOnly cookie set karke user ko wapas tumhari Cloudflare Pages site par bhej deta hai. Phir React app credentials: "include" ke saath /api/me call karke user dikha deta hai.',
    payloadTitle: 'Response Headers + Pages /api/me Fetch',
    payload: `HTTP/1.1 302 Found
Location: https://your-app.pages.dev
Set-Cookie: app_session=...; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=604800

// Then on Cloudflare Pages React app:
fetch("https://your-worker.workers.dev/api/me", { credentials: "include" })`,
    pitfallEn:
      'If Pages is on *.pages.dev and Worker is on *.workers.dev, browsers treat them as cross-site! You MUST use SameSite=None; Secure and CORS Access-Control-Allow-Credentials: true.',
    pitfallHi:
      'Agar Pages *.pages.dev par hai aur Worker *.workers.dev par, to browser unhe alag site maanta hai — isliye SameSite=None; Secure aur CORS credentials: true dono chahiye!',
  },
];

const NODES = [
  {id: 'pages', label: 'Cloudflare Pages', sub: 'React Frontend', x: 110},
  {id: 'worker', label: 'Cloudflare Worker', sub: 'Secrets + Auth API', x: 350},
  {id: 'google', label: 'Google OAuth 2.0', sub: 'Consent & Token', x: 590},
  {id: 'd1', label: 'Cloudflare D1', sub: 'SQLite Database', x: 830},
] as const;

export function FlowSimulator({lang}: FlowSimulatorProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const isHi = lang === 'hi';

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= FLOW_STEPS.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 3200);
    return () => clearInterval(timer);
  }, [playing]);

  const step = FLOW_STEPS[stepIdx];
  const fromNode = NODES.find((n) => n.id === step.from)!;
  const toNode = NODES.find((n) => n.id === step.to)!;

  return (
    <div className="space-y-6">
      {/* Top Architecture Stage */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <h2 className="text-xl font-semibold text-slate-900">
              {isHi
                ? 'Step-by-Step Google OAuth Flow Simulator'
                : 'Step-by-Step Google OAuth Flow Simulator'}
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              {isHi
                ? 'Har step par click karke samjho ki Secret kahan rehta hai aur D1 kab update hota hai.'
                : 'Step through how requests travel between Pages, Worker, Google, and D1.'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setStepIdx((s) => Math.max(0, s - 1))}
              disabled={stepIdx === 0}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>{isHi ? 'Prev' : 'Prev'}</span>
            </button>
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg whitespace-nowrap cursor-pointer"
            >
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{playing ? 'Pause' : isHi ? 'Auto Play' : 'Auto Play'}</span>
            </button>
            <button
              type="button"
              onClick={() => setStepIdx((s) => Math.min(FLOW_STEPS.length - 1, s + 1))}
              disabled={stepIdx === FLOW_STEPS.length - 1}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              <span>{isHi ? 'Next' : 'Next'}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setStepIdx(0);
              }}
              aria-label="Reset simulation"
              className="inline-flex items-center justify-center p-1.5 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Interactive Sequence SVG Stage */}
        <div className="mt-6 overflow-x-auto">
          <svg
            viewBox="0 0 940 190"
            className="w-full min-w-[680px] h-auto select-none"
            role="img"
            aria-label="Cloudflare Google OAuth architecture sequence diagram"
          >
            <defs>
              <marker
                id="flow-arrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#ea580c" />
              </marker>
            </defs>

            {/* Actor boxes */}
            {NODES.map((node) => {
              const isActive = node.id === step.from || node.id === step.to;
              const isWorker = node.id === 'worker';
              return (
                <g key={node.id}>
                  <rect
                    x={node.x - 95}
                    y={18}
                    width={190}
                    height={64}
                    rx={10}
                    fill={isActive ? (isWorker ? '#fff7ed' : '#f8fafc') : '#ffffff'}
                    stroke={isActive ? '#ea580c' : '#cbd5e1'}
                    strokeWidth={isActive ? 2 : 1}
                  />
                  <text
                    x={node.x}
                    y={44}
                    textAnchor="middle"
                    fill="#0f172a"
                    fontSize="13"
                    fontWeight="600"
                    fontFamily="Plus Jakarta Sans, sans-serif"
                  >
                    {node.label}
                  </text>
                  <text
                    x={node.x}
                    y={64}
                    textAnchor="middle"
                    fill="#64748b"
                    fontSize="11"
                    fontFamily="DM Sans, sans-serif"
                  >
                    {node.sub}
                  </text>
                  <line
                    x1={node.x}
                    y1={82}
                    x2={node.x}
                    y2={170}
                    stroke="#e2e8f0"
                    strokeDasharray="4 4"
                  />
                </g>
              );
            })}

            {/* Active request arrow */}
            <line
              x1={fromNode.x}
              y1={126}
              x2={toNode.x > fromNode.x ? toNode.x - 10 : toNode.x + 10}
              y2={126}
              stroke="#ea580c"
              strokeWidth={2.5}
              markerEnd="url(#flow-arrow)"
            />

            <rect
              x={(fromNode.x + toNode.x) / 2 - 125}
              y={96}
              width={250}
              height={24}
              rx={6}
              fill="#0f172a"
            />
            <text
              x={(fromNode.x + toNode.x) / 2}
              y={112}
              textAnchor="middle"
              fill="#f8fafc"
              fontSize="11"
              fontFamily="JetBrains Mono, monospace"
            >
              Step {step.index}: {fromNode.id.toUpperCase()} → {toNode.id.toUpperCase()}
            </text>
          </svg>
        </div>

        {/* Step selector strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 mt-4 pt-4 border-t border-slate-100">
          {FLOW_STEPS.map((s, idx) => {
            const active = idx === stepIdx;
            return (
              <button
                key={s.index}
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setStepIdx(idx);
                }}
                className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-orange-500 bg-orange-50 text-slate-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                }`}
              >
                <div className="text-[11px] font-mono font-semibold text-orange-700 tabular-nums">
                  0{s.index}
                </div>
                <div className="text-xs font-medium mt-0.5 line-clamp-2">
                  {isHi ? s.titleHi : s.titleEn}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Bottom 2-Column Concept & Payload Deck */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 tabular-nums">
            <span>Step {step.index} of 6</span>
            <span aria-hidden="true">·</span>
            <span className="text-orange-700 font-medium">
              {isHi ? step.secretNoteHi : step.secretNoteEn}
            </span>
          </div>
          <h3 className="text-lg font-semibold text-slate-900">
            {isHi ? step.titleHi : step.titleEn}
          </h3>
          <p className="text-sm text-slate-700 leading-relaxed">
            {isHi ? step.explanationHi : step.explanationEn}
          </p>

          <div className="p-4 rounded-lg bg-amber-50/70 border border-amber-200 space-y-1">
            <div className="text-xs font-semibold text-amber-900">
              {isHi ? 'Common Galti (Avoid This)' : 'Common Mistake to Avoid'}
            </div>
            <p className="text-xs text-amber-900/90 leading-relaxed">
              {isHi ? step.pitfallHi : step.pitfallEn}
            </p>
          </div>
        </div>

        <div className="lg:col-span-6 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
            <span className="font-medium text-slate-200">{step.payloadTitle}</span>
            <span className="inline-flex items-center gap-1 text-orange-400 font-mono">
              <ArrowRight className="w-3.5 h-3.5" />
              <span>{step.from} to {step.to}</span>
            </span>
          </div>
          <pre className="text-xs font-mono text-slate-100 whitespace-pre-wrap leading-relaxed overflow-x-auto">
            {step.payload}
          </pre>
        </div>
      </div>
    </div>
  );
}
