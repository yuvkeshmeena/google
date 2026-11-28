import {useCallback, useEffect, useState} from 'react';
import {Download} from 'lucide-react';
import {CodeExplorer} from './components/CodeExplorer';
import {FlowSimulator} from './components/FlowSimulator';
import {LiveSandbox} from './components/LiveSandbox';
import {SetupGuide} from './components/SetupGuide';
import {buildCloudflareTemplates} from './data/cloudflareTemplates';
import type {CloudflareConfigParams} from './data/cloudflareTemplates';
import type {AppConfig, D1InspectData, D1Session, D1User, Lang} from './types/auth';
import {createZipBlob} from './utils/zip';

type ActiveTab = 'sandbox' | 'flow' | 'code' | 'guide';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('sandbox');
  const [lang, setLang] = useState<Lang>('hi');

  const [config, setConfig] = useState<AppConfig | null>(null);
  const [bearerToken, setBearerToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<D1User | null>(null);
  const [currentSession, setCurrentSession] = useState<D1Session | null>(null);
  const [d1Data, setD1Data] = useState<D1InspectData>({
    users: [],
    sessions: [],
    sqlTrace: [],
  });
  const [authLoading, setAuthLoading] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);

  const [cfConfig, setCfConfig] = useState<CloudflareConfigParams>({
    workerUrl: 'https://google-auth-worker.your-subdomain.workers.dev',
    pagesUrl: 'https://google-auth-pages.pages.dev',
    d1DatabaseName: 'google-auth-db',
    d1DatabaseId: 'REPLACE_WITH_YOUR_D1_DATABASE_ID',
    googleClientIdExample: 'YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com',
  });

  const refreshAuthAndD1 = useCallback(
    async (overrideToken?: string | null) => {
      const tokenToUse = overrideToken !== undefined ? overrideToken : bearerToken;
      const headers: Record<string, string> = {};
      if (tokenToUse) {
        headers.Authorization = `Bearer ${tokenToUse}`;
      }

      const [meRes, d1Res] = await Promise.all([
        fetch('/api/auth/me', {headers, credentials: 'include'}),
        fetch('/api/d1/inspect', {headers, credentials: 'include'}),
      ]);

      if (meRes.ok) {
        const meJson = (await meRes.json()) as {
          authenticated: boolean;
          user: D1User;
          session: D1Session;
        };
        if (meJson.authenticated) {
          setCurrentUser(meJson.user);
          setCurrentSession(meJson.session);
        } else {
          setCurrentUser(null);
          setCurrentSession(null);
        }
      } else {
        setCurrentUser(null);
        setCurrentSession(null);
      }

      if (d1Res.ok) {
        const d1Json = (await d1Res.json()) as D1InspectData;
        setD1Data(d1Json);
      }
    },
    [bearerToken]
  );

  useEffect(() => {
    fetch('/api/config')
      .then((res) => res.json())
      .then((data: AppConfig) => setConfig(data))
      .catch(() => setConfig(null));

    refreshAuthAndD1(null);
  }, [refreshAuthAndD1]);

  // Listen for OAuth popup completion via cross-origin postMessage
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin;
      if (
        origin !== window.location.origin &&
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost')
      ) {
        return;
      }

      const data = event.data as {type?: string; token?: string; error?: string} | null;
      if (!data || !data.type) return;

      if (data.type === 'OAUTH_AUTH_SUCCESS') {
        const token = data.token || null;
        setBearerToken(token);
        setOauthError(null);
        setAuthLoading(false);
        refreshAuthAndD1(token);
      } else if (data.type === 'OAUTH_AUTH_ERROR') {
        setAuthLoading(false);
        setOauthError(data.error || 'Google authentication failed.');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [refreshAuthAndD1]);

  const handleLiveGoogleLogin = async () => {
    setOauthError(null);
    setAuthLoading(true);
    try {
      const res = await fetch('/api/auth/url');
      const data = (await res.json()) as {url?: string; error?: string; message?: string};
      if (!res.ok || !data.url) {
        setOauthError(data.message || 'Unable to start Google OAuth.');
        setAuthLoading(false);
        return;
      }

      // Open Google's OAuth URL directly in popup (required in iframe context)
      const popup = window.open(data.url, 'google_oauth_popup', 'width=560,height=680');
      if (!popup) {
        setOauthError(
          lang === 'hi'
            ? 'Browser ne popup block kar diya. Please popup allow karke dobara try karo.'
            : 'Popup was blocked by your browser. Please allow popups and try again.'
        );
        setAuthLoading(false);
        return;
      }

      const pollClosed = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(pollClosed);
          setAuthLoading(false);
        }
      }, 600);
    } catch {
      setOauthError('Failed to connect to auth endpoint.');
      setAuthLoading(false);
    }
  };

  const handleSandboxLogin = async (payload: {name: string; email: string; picture: string}) => {
    setOauthError(null);
    setAuthLoading(true);
    try {
      const res = await fetch('/api/sandbox/login', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {token?: string; message?: string};
      if (!res.ok || !data.token) {
        setOauthError(data.message || 'Simulated login failed.');
        return;
      }
      setBearerToken(data.token);
      await refreshAuthAndD1(data.token);
    } catch {
      setOauthError('Network error during simulated login.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    setAuthLoading(true);
    try {
      const headers: Record<string, string> = {};
      if (bearerToken) {
        headers.Authorization = `Bearer ${bearerToken}`;
      }
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers,
        credentials: 'include',
      });
      setBearerToken(null);
      setCurrentUser(null);
      setCurrentSession(null);
      await refreshAuthAndD1(null);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleResetD1 = async () => {
    await fetch('/api/d1/reset', {method: 'POST', credentials: 'include'});
    setBearerToken(null);
    setCurrentUser(null);
    setCurrentSession(null);
    await refreshAuthAndD1(null);
  };

  const handleDownloadZip = () => {
    const files = buildCloudflareTemplates(cfConfig).map((f) => ({
      path: f.path,
      content: f.content,
    }));
    const blob = createZipBlob(files);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cloudflare-google-auth-kit.zip';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const navItems: {id: ActiveTab; label: string}[] = [
    {id: 'sandbox', label: 'Live Sandbox'},
    {id: 'flow', label: 'Flow Simulator'},
    {id: 'code', label: 'Worker & D1 Code'},
    {id: 'guide', label: 'Setup Guide'},
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-[1360px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('sandbox')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cloudflare Auth Lab
          </button>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-orange-600 text-slate-900 font-semibold'
                      : 'border-transparent hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleDownloadZip}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Kit</span>
            </button>
          </div>
        </div>

        {/* Mobile compact nav */}
        <div className="md:hidden border-t border-slate-100 px-4 py-2 flex items-center gap-2 overflow-x-auto">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1360px] w-full mx-auto px-6 py-8 space-y-8">
        {/* Workspace Hero & Language Switch */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
          <div className="max-w-2xl space-y-1.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
              {lang === 'hi'
                ? 'Cloudflare Pages, Workers aur D1 par Google Login Seekho'
                : 'Google OAuth 2.0 on Cloudflare Pages, Workers & D1'}
            </h1>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              {lang === 'hi'
                ? 'Live sandbox test karo, OAuth flow samjho, aur ready-to-deploy Worker + D1 code download karke apne Google Secrets lagao.'
                : 'Test the live OAuth flow, inspect D1 SQLite queries in real time, and export the production Worker + Pages starter kit.'}
            </p>
          </div>

          <div
            role="group"
            aria-label="Explanation language"
            className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg self-start sm:self-auto shrink-0"
          >
            <button
              type="button"
              onClick={() => setLang('hi')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                lang === 'hi'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Hinglish
            </button>
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                lang === 'en'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              English
            </button>
          </div>
        </div>

        {/* Active View */}
        {activeTab === 'sandbox' && (
          <LiveSandbox
            lang={lang}
            config={config}
            currentUser={currentUser}
            currentSession={currentSession}
            d1Data={d1Data}
            authLoading={authLoading}
            onLiveGoogleLogin={handleLiveGoogleLogin}
            onSandboxLogin={handleSandboxLogin}
            onLogout={handleLogout}
            onResetD1={handleResetD1}
            oauthError={oauthError}
            onClearError={() => setOauthError(null)}
          />
        )}

        {activeTab === 'flow' && <FlowSimulator lang={lang} />}

        {activeTab === 'code' && (
          <CodeExplorer
            lang={lang}
            cfConfig={cfConfig}
            onChangeConfig={setCfConfig}
            onDownloadZip={handleDownloadZip}
          />
        )}

        {activeTab === 'guide' && <SetupGuide lang={lang} cfConfig={cfConfig} />}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-[1360px] mx-auto px-6 py-5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>Cloudflare Auth Lab · Google OAuth 2.0 + PKCE + D1 Learning Workspace</span>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setActiveTab('code')}
              className="hover:text-slate-900 cursor-pointer"
            >
              Worker &amp; D1 Code
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('guide')}
              className="hover:text-slate-900 cursor-pointer"
            >
              Setup Guide
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
