import {useState} from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  KeyRound,
  LogOut,
  RotateCcw,
  ShieldCheck,
  Terminal,
  UserCheck,
} from 'lucide-react';
import type {AppConfig, D1InspectData, D1Session, D1User, Lang} from '../types/auth';

interface LiveSandboxProps {
  lang: Lang;
  config: AppConfig | null;
  currentUser: D1User | null;
  currentSession: D1Session | null;
  d1Data: D1InspectData;
  authLoading: boolean;
  onLiveGoogleLogin: () => Promise<void>;
  onSandboxLogin: (payload: {name: string; email: string; picture: string}) => Promise<void>;
  onLogout: () => Promise<void>;
  onResetD1: () => Promise<void>;
  oauthError: string | null;
  onClearError: () => void;
}

const SAMPLE_PROFILES = [
  {
    name: 'Ananya Sharma',
    email: 'ananya.dev@example.com',
    picture: '/src/assets/images/avatar_learner_one_1795857262185.jpg',
    role: 'Full-Stack Learner',
  },
  {
    name: 'Meera Nair',
    email: 'meera.cloud@example.com',
    picture: '/src/assets/images/avatar_learner_two_1795857262251.jpg',
    role: 'Workers Developer',
  },
];

export function LiveSandbox({
  lang,
  config,
  currentUser,
  currentSession,
  d1Data,
  authLoading,
  onLiveGoogleLogin,
  onSandboxLogin,
  onLogout,
  onResetD1,
  oauthError,
  onClearError,
}: LiveSandboxProps) {
  const [d1Tab, setD1Tab] = useState<'users' | 'sessions' | 'sql'>('users');
  const [selectedProfileIdx, setSelectedProfileIdx] = useState(0);
  const [customName, setCustomName] = useState('Rohan Verma');
  const [customEmail, setCustomEmail] = useState('rohan.verma@example.com');
  const [useCustomProfile, setUseCustomProfile] = useState(false);
  const [copiedUri, setCopiedUri] = useState(false);
  const [imgError, setImgError] = useState(false);

  const isHi = lang === 'hi';

  const copyCallbackUri = async () => {
    if (!config?.callbackUrl) return;
    await navigator.clipboard.writeText(config.callbackUrl);
    setCopiedUri(true);
    setTimeout(() => setCopiedUri(false), 1800);
  };

  const handleSimulatedLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    onClearError();
    if (useCustomProfile) {
      await onSandboxLogin({
        name: customName.trim(),
        email: customEmail.trim(),
        picture: SAMPLE_PROFILES[0].picture,
      });
    } else {
      const p = SAMPLE_PROFILES[selectedProfileIdx];
      await onSandboxLogin({
        name: p.name,
        email: p.email,
        picture: p.picture,
      });
    }
  };

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Left 7 Columns: Live Google OAuth + Simulated Worker Auth */}
      <div className="lg:col-span-7 space-y-6">
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-100">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">
                {isHi ? 'Google Login Live & Sandbox Test' : 'Google Login Live & Sandbox Test'}
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                {isHi
                  ? 'Dekho kaise Worker Google se code exchange karta hai aur D1 database mein user session save hota hai.'
                  : 'Test real Google OAuth or run a local Worker + D1 simulation to inspect database writes.'}
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-medium">
              {config?.googleConfigured ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-700">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{isHi ? 'Google Secrets Active' : 'Google Secrets Active'}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-amber-700">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{isHi ? 'Sandbox Mode (Secrets Pending)' : 'Sandbox Mode (Secrets Pending)'}</span>
                </span>
              )}
            </div>
          </div>

          {oauthError && (
            <div className="mt-5 p-3.5 rounded-lg border border-red-200 bg-red-50 flex items-start justify-between gap-3">
              <p className="text-sm text-red-800">{oauthError}</p>
              <button
                type="button"
                onClick={onClearError}
                className="text-xs font-medium text-red-700 hover:text-red-900 whitespace-nowrap shrink-0"
              >
                {isHi ? 'Band karo' : 'Dismiss'}
              </button>
            </div>
          )}

          {/* Authenticated State vs Login Controls */}
          {currentUser && currentSession ? (
            <div className="mt-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-4 min-w-0">
                  {!imgError && currentUser.picture ? (
                    <img
                      src={currentUser.picture}
                      alt={currentUser.name}
                      referrerPolicy="no-referrer"
                      onError={() => setImgError(true)}
                      className="w-14 h-14 rounded-full object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-full bg-slate-200 flex items-center justify-center text-slate-700 font-semibold text-lg shrink-0">
                      {currentUser.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-medium text-emerald-700">
                      <UserCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {currentUser.source === 'google_live'
                          ? isHi
                            ? 'Live Google Account Verified'
                            : 'Live Google Account Verified'
                          : isHi
                            ? 'Simulated Worker Session Active'
                            : 'Simulated Worker Session Active'}
                      </span>
                    </div>
                    <h3 className="text-lg font-semibold text-slate-900 truncate mt-0.5">
                      {currentUser.name}
                    </h3>
                    <p className="text-sm text-slate-600 truncate">{currentUser.email}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onLogout}
                  disabled={authLoading}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{isHi ? 'Sign out' : 'Sign out'}</span>
                </button>
              </div>

              {/* Session & D1 Record Metadata */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-xs text-slate-500">D1 User ID</div>
                  <div className="text-xs font-mono font-medium text-slate-900 mt-1 truncate tabular-nums">
                    {currentUser.id}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-xs text-slate-500">Google Sub / ID</div>
                  <div className="text-xs font-mono font-medium text-slate-900 mt-1 truncate tabular-nums">
                    {currentUser.google_id}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-xs text-slate-500">Session Token (Masked)</div>
                  <div className="text-xs font-mono font-medium text-slate-900 mt-1 truncate tabular-nums">
                    {currentSession.idMasked}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-6 space-y-6">
              {/* Option A: Real Google OAuth */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    {isHi ? '1. Real Google Login Test' : '1. Real Google OAuth Test'}
                  </h3>
                  <span className="text-xs text-slate-500">
                    {isHi ? 'Popup + PKCE + D1 Upsert' : 'Popup + PKCE + D1 Upsert'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={onLiveGoogleLogin}
                  disabled={authLoading || !config?.googleConfigured}
                  className={`w-full sm:w-auto inline-flex items-center justify-center gap-3 px-5 py-2.5 rounded-lg border text-sm font-medium transition-colors whitespace-nowrap ${
                    config?.googleConfigured
                      ? 'bg-white border-slate-300 text-slate-900 hover:bg-slate-50 cursor-pointer shadow-xs'
                      : 'bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <GoogleIcon />
                  <span>{isHi ? 'Continue with Google' : 'Continue with Google'}</span>
                </button>

                {!config?.googleConfigured && (
                  <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="flex items-start gap-2.5 text-xs text-slate-700">
                      <KeyRound className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <p className="leading-relaxed">
                        {isHi
                          ? 'Real Google button activate karne ke liye AI Studio Secrets mein GOOGLE_CLIENT_ID aur GOOGLE_CLIENT_SECRET add karo, aur Google Cloud Console mein yeh Callback URI daalo:'
                          : 'To enable real Google sign-in right here, add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in AI Studio Secrets, and register this exact Redirect URI in Google Cloud Console:'}
                      </p>
                    </div>
                    {config?.callbackUrl && (
                      <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-md px-3 py-2">
                        <code className="text-xs font-mono text-slate-800 truncate">
                          {config.callbackUrl}
                        </code>
                        <button
                          type="button"
                          onClick={copyCallbackUri}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {copiedUri ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedUri ? 'Copied' : 'Copy'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="border-t border-slate-100 pt-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      {isHi
                        ? '2. Simulated Google + Worker + D1 Login (Bina Setup Ke Test Karo)'
                        : '2. Simulated Google + Worker + D1 Login (Instant Test)'}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {isHi
                        ? 'Yeh bilkul asli Cloudflare Worker ki tarah D1 mein UPSERT aur session create karta hai.'
                        : 'Executes the exact Worker D1 UPSERT and session creation flow locally.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setUseCustomProfile((v) => !v)}
                    className="text-xs font-medium text-orange-700 hover:text-orange-800 whitespace-nowrap cursor-pointer"
                  >
                    {useCustomProfile
                      ? isHi
                        ? 'Sample profile chuno'
                        : 'Use sample profile'
                      : isHi
                        ? 'Apna naam/email daalo'
                        : 'Enter custom test user'}
                  </button>
                </div>

                <form onSubmit={handleSimulatedLogin} className="space-y-4">
                  {!useCustomProfile ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {SAMPLE_PROFILES.map((profile, idx) => {
                        const selected = selectedProfileIdx === idx;
                        return (
                          <button
                            key={profile.email}
                            type="button"
                            onClick={() => setSelectedProfileIdx(idx)}
                            className={`flex items-center gap-3 p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                              selected
                                ? 'border-orange-500 bg-orange-50/60'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <img
                              src={profile.picture}
                              alt={profile.name}
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 rounded-full object-cover shrink-0 border border-slate-200"
                            />
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-slate-900 truncate">
                                {profile.name}
                              </div>
                              <div className="text-xs text-slate-500 truncate">{profile.email}</div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          {isHi ? 'Test Display Name' : 'Test Display Name'}
                        </label>
                        <input
                          type="text"
                          value={customName}
                          onChange={(e) => setCustomName(e.target.value)}
                          required
                          maxLength={80}
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          {isHi ? 'Test Google Email' : 'Test Google Email'}
                        </label>
                        <input
                          type="email"
                          value={customEmail}
                          onChange={(e) => setCustomEmail(e.target.value)}
                          required
                          maxLength={120}
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
                        />
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={authLoading}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>
                      {authLoading
                        ? isHi
                          ? 'Worker execute ho raha hai...'
                          : 'Running Worker flow...'
                        : isHi
                          ? 'Simulate Worker + D1 Login'
                          : 'Simulate Worker + D1 Login'}
                    </span>
                  </button>
                </form>
              </div>
            </div>
          )}
        </section>

        {/* Beginner Mental Model Strip */}
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-slate-900">
            {isHi ? 'Cloudflare Stack Mein Kaun Kya Karta Hai?' : 'Role of Each Cloudflare Layer'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-900">1. Cloudflare Pages</div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {isHi
                  ? 'React UI host karta hai. Yahan sirf "Continue with Google" button aur /api/me call hoti hai — koi secret nahi!'
                  : 'Hosts the React frontend. Only redirects to Worker /auth/login and fetches /api/me with credentials.'}
              </p>
            </div>
            <div className="space-y-1">
              <div className="text-xs font-semibold text-orange-700">2. Cloudflare Workers</div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {isHi
                  ? 'GOOGLE_CLIENT_SECRET yahan safe rehta hai. Yeh Google se auth code swap karke token aur profile laata hai.'
                  : 'Holds GOOGLE_CLIENT_SECRET safely via wrangler secret. Exchanges the OAuth code and signs cookies.'}
              </p>
            </div>
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-900">3. Cloudflare D1</div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {isHi
                  ? 'Serverless SQLite DB. Users ki Google ID, email, aur active login sessions permanently store karta hai.'
                  : 'Serverless SQLite database storing users, sessions, and short-lived PKCE states.'}
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Right 5 Columns: Live D1 Database Inspector */}
      <aside className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Database className="w-4 h-4 text-orange-600 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900 truncate">
              {isHi ? 'Live D1 Database Inspector' : 'Live D1 Database Inspector'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onResetD1}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isHi ? 'Reset' : 'Reset'}</span>
          </button>
        </div>

        {/* Segmented Filter Tabs */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setD1Tab('users')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                d1Tab === 'users'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              users ({d1Data.users.length})
            </button>
            <button
              type="button"
              onClick={() => setD1Tab('sessions')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                d1Tab === 'sessions'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              sessions ({d1Data.sessions.length})
            </button>
            <button
              type="button"
              onClick={() => setD1Tab('sql')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                d1Tab === 'sql'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              SQL Log ({d1Data.sqlTrace.length})
            </button>
          </div>
        </div>

        <div className="p-5">
          {d1Tab === 'users' && (
            <div className="space-y-3">
              {d1Data.users.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">
                  {isHi ? 'Abhi koi user row nahi hai.' : 'No user rows in D1 yet.'}
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                  {d1Data.users.map((u) => {
                    const isActive = currentUser?.id === u.id;
                    return (
                      <div
                        key={u.id}
                        className={`p-3.5 text-xs space-y-1.5 ${
                          isActive ? 'bg-emerald-50/50' : 'bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 truncate">{u.name}</span>
                          {isActive && (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium whitespace-nowrap shrink-0">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Active</span>
                            </span>
                          )}
                        </div>
                        <div className="text-slate-600 truncate">{u.email}</div>
                        <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500 tabular-nums pt-1">
                          <span className="truncate">id: {u.id}</span>
                          <span className="shrink-0">last: {formatTime(u.last_login_at)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {d1Tab === 'sessions' && (
            <div className="space-y-3">
              {d1Data.sessions.length === 0 ? (
                <div className="text-center py-8 px-4 border border-dashed border-slate-200 rounded-lg">
                  <p className="text-xs text-slate-600">
                    {isHi
                      ? 'Abhi koi active session nahi hai. Left side se Login test karo to D1 sessions table update hoga.'
                      : 'No active sessions yet. Trigger a login on the left to insert a D1 session row.'}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                  {d1Data.sessions.map((s) => (
                    <div
                      key={s.idMasked}
                      className={`p-3.5 text-xs space-y-1.5 ${
                        s.isCurrent ? 'bg-emerald-50/50' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <code className="font-mono font-medium text-slate-900 tabular-nums">
                          {s.idMasked}
                        </code>
                        {s.isCurrent && (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium whitespace-nowrap shrink-0">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Current Cookie</span>
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-500 tabular-nums">
                        <span>user_id: {s.user_id}</span>
                        <span>{s.auth_mode === 'google_live' ? 'Google Live' : 'Simulated'}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {d1Tab === 'sql' && (
            <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
              {d1Data.sqlTrace.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-lg bg-slate-900 text-slate-100 p-3 space-y-2 border border-slate-800"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 font-mono tabular-nums">
                    <span className="inline-flex items-center gap-1.5 text-orange-400 font-medium">
                      <Terminal className="w-3 h-3" />
                      <span>{entry.operation}</span>
                    </span>
                    <span>{formatTime(entry.timestamp)}</span>
                  </div>
                  <pre className="text-[11px] font-mono text-slate-200 whitespace-pre-wrap leading-relaxed overflow-x-auto">
                    {entry.sql}
                  </pre>
                  <div className="text-[10px] font-mono text-slate-400 truncate">
                    bindings: {JSON.stringify(entry.paramsPreview)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}
