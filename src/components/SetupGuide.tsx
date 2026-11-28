import {useState} from 'react';
import {Check, CheckSquare, Copy, Square, Wrench} from 'lucide-react';
import type {CloudflareConfigParams} from '../data/cloudflareTemplates';
import type {Lang} from '../types/auth';

interface SetupGuideProps {
  lang: Lang;
  cfConfig: CloudflareConfigParams;
}

export function SetupGuide({lang, cfConfig}: SetupGuideProps) {
  const [completed, setCompleted] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [selectedError, setSelectedError] = useState(0);
  const isHi = lang === 'hi';

  const cleanWorker = cfConfig.workerUrl.replace(/\/+$/, '');
  const cleanPages = cfConfig.pagesUrl.replace(/\/+$/, '');
  const dbName = cfConfig.d1DatabaseName.trim() || 'google-auth-db';

  const steps = [
    {
      id: 'gcp',
      num: '01',
      titleEn: 'Create Google OAuth 2.0 Client ID',
      titleHi: 'Google Cloud Console se Client ID & Secret banao',
      descEn:
        'Open Google Cloud Console -> APIs & Services -> Credentials -> Create Credentials -> OAuth client ID (Web application).',
      descHi:
        'Google Cloud Console -> APIs & Services -> Credentials -> Create Credentials -> OAuth client ID (Web application) select karo.',
      commands: `# Authorized JavaScript origins:\n${cleanPages}\n\n# Authorized redirect URIs (Point to WORKER, not Pages!):\n${cleanWorker}/auth/callback`,
    },
    {
      id: 'd1',
      num: '02',
      titleEn: 'Create Cloudflare D1 Database & Apply Schema',
      titleHi: 'Cloudflare D1 Database banao aur schema.sql run karo',
      descEn:
        'Create the D1 database with Wrangler, copy the printed database_id into wrangler.toml, then apply schema.sql remotely.',
      descHi:
        'Terminal mein yeh commands chalao. Pehli command se jo database_id mile, use wrangler.toml mein paste karo, phir schema.sql run karo.',
      commands: `cd worker\nnpm install\nnpx wrangler login\nnpx wrangler d1 create ${dbName}\n\n# Paste database_id into wrangler.toml, then run:\nnpx wrangler d1 execute ${dbName} --remote --file=./schema.sql`,
    },
    {
      id: 'secrets',
      num: '03',
      titleEn: 'Store GOOGLE_CLIENT_SECRET Safely in Workers',
      titleHi: 'Worker mein GOOGLE_CLIENT_SECRET secret daalo',
      descEn:
        'Put GOOGLE_CLIENT_ID inside wrangler.toml [vars], and upload GOOGLE_CLIENT_SECRET encrypted via Wrangler Secrets so it never appears in Git.',
      descHi:
        'GOOGLE_CLIENT_ID ko wrangler.toml ke [vars] mein rakho, aur Client Secret ko Wrangler encrypted secret se daalo:',
      commands: `npx wrangler secret put GOOGLE_CLIENT_SECRET\n# Paste your Google Client Secret when prompted and press Enter`,
    },
    {
      id: 'deploy',
      num: '04',
      titleEn: 'Deploy Worker & Connect Cloudflare Pages',
      titleHi: 'Worker aur Pages dono deploy karke connect karo',
      descEn:
        'Deploy the Worker first, then set VITE_WORKER_URL in Cloudflare Pages environment variables and deploy the frontend.',
      descHi:
        'Pehle Worker deploy karo, phir Pages ke Environment Variables mein VITE_WORKER_URL set karke frontend deploy karo:',
      commands: `# Deploy Worker\nnpx wrangler deploy\n\n# Deploy Pages (from pages/ folder)\ncd ../pages\nnpm install\nnpm run build\nnpx wrangler pages deploy dist --project-name=google-auth-pages`,
    },
  ];

  const errors = [
    {
      code: 'Error 400: redirect_uri_mismatch',
      causeEn:
        'The redirect_uri sent by your Worker does not match Google Cloud Console Authorized Redirect URIs.',
      causeHi:
        'Worker jo redirect_uri bhej raha hai aur Google Cloud Console mein jo URI saved hai, woh match nahi ho rahe.',
      fixEn: `Add exact URI: ${cleanWorker}/auth/callback in Google Cloud Console (no trailing slash, exact https).`,
      fixHi: `Google Cloud Console mein exact yeh URI daalo: ${cleanWorker}/auth/callback (extra slash mat lagana).`,
    },
    {
      code: 'D1_ERROR: no such table: users',
      causeEn: 'You ran schema.sql only on --local or forgot to execute it on the remote D1 database.',
      causeHi: 'Tumne schema.sql sirf local mein chalaya ya remote D1 par run karna bhool gaye.',
      fixEn: `Run: npx wrangler d1 execute ${dbName} --remote --file=./schema.sql`,
      fixHi: `Yeh command chalao: npx wrangler d1 execute ${dbName} --remote --file=./schema.sql`,
    },
    {
      code: 'Logged in, but /api/me returns 401 on Pages',
      causeEn:
        'Pages (*.pages.dev) and Worker (*.workers.dev) are different sites, so SameSite=Lax cookies get dropped on cross-site fetch.',
      causeHi:
        'Pages (*.pages.dev) aur Worker (*.workers.dev) alag domains hain, isliye SameSite=Lax cookie browser block kar deta hai.',
      fixEn:
        'Keep SameSite=None; Secure; HttpOnly on Set-Cookie and pass credentials: "include" in fetch(), OR map both to your custom domain (app.domain.com & api.domain.com).',
      fixHi:
        'Cookie mein SameSite=None; Secure; HttpOnly rakho aur fetch mein credentials: "include" pass karo, ya dono ko apne custom domain par lagao.',
    },
    {
      code: 'invalid_client (Unauthorized)',
      causeEn: 'GOOGLE_CLIENT_ID in wrangler.toml or GOOGLE_CLIENT_SECRET in Wrangler Secrets is incorrect.',
      causeHi: 'GOOGLE_CLIENT_ID ya GOOGLE_CLIENT_SECRET mein galat value ya extra space hai.',
      fixEn: 'Re-run `npx wrangler secret put GOOGLE_CLIENT_SECRET` cleanly without quotes or spaces.',
      fixHi: 'Dobara `npx wrangler secret put GOOGLE_CLIENT_SECRET` run karke bina quotes/space ke secret paste karo.',
    },
  ];

  const doneCount = Object.values(completed).filter(Boolean).length;

  const toggleStep = (id: string) => {
    setCompleted((prev) => ({...prev, [id]: !prev[id]}));
  };

  const copyCommand = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  return (
    <div className="space-y-8">
      {/* Progress Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">
            {isHi
              ? 'Step-by-Step Deployment Checklist'
              : 'Step-by-Step Deployment Checklist'}
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            {isHi
              ? 'Har step complete hone par tick karo. Saare commands tumhare custom URLs ke hisab se updated hain.'
              : 'Check off each milestone as you configure Google Cloud, Cloudflare D1, Workers, and Pages.'}
          </p>
        </div>
        <div className="text-right tabular-nums">
          <div className="text-2xl font-bold text-slate-900">
            {doneCount} / {steps.length}
          </div>
          <div className="text-xs text-slate-500">
            {isHi ? 'Steps Complete' : 'Steps Complete'}
          </div>
        </div>
      </section>

      {/* 4 Checklist Steps */}
      <div className="space-y-4">
        {steps.map((step) => {
          const isDone = Boolean(completed[step.id]);
          return (
            <section
              key={step.id}
              className={`bg-white border rounded-xl p-6 transition-colors ${
                isDone ? 'border-emerald-300 bg-emerald-50/20' : 'border-slate-200'
              }`}
            >
              <div className="flex items-start justify-between gap-4">
                <button
                  type="button"
                  onClick={() => toggleStep(step.id)}
                  className="flex items-start gap-3.5 text-left cursor-pointer"
                >
                  {isDone ? (
                    <CheckSquare className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <Square className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="text-xs font-mono font-semibold text-orange-700 tabular-nums">
                      {step.num}.
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                      {isHi ? step.titleHi : step.titleEn}
                    </h3>
                    <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                      {isHi ? step.descHi : step.descEn}
                    </p>
                  </div>
                </button>
              </div>

              <div className="mt-4 rounded-lg bg-slate-900 border border-slate-800 p-4">
                <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-800">
                  <span className="text-[11px] font-mono text-slate-400">Terminal / Config</span>
                  <button
                    type="button"
                    onClick={() => copyCommand(step.id, step.commands)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
                  >
                    {copiedKey === step.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="text-xs font-mono text-slate-100 whitespace-pre-wrap leading-relaxed overflow-x-auto">
                  {step.commands}
                </pre>
              </div>
            </section>
          );
        })}
      </div>

      {/* Troubleshooting Matrix */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Wrench className="w-4 h-4 text-orange-600" />
          <h3 className="text-base font-semibold text-slate-900">
            {isHi ? 'Common Errors & Instant Fixes' : 'Common Errors & Instant Fixes'}
          </h3>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 space-y-2">
            {errors.map((err, i) => (
              <button
                key={err.code}
                type="button"
                onClick={() => setSelectedError(i)}
                className={`w-full text-left px-3.5 py-2.5 rounded-lg border text-xs font-mono transition-colors cursor-pointer ${
                  selectedError === i
                    ? 'border-orange-500 bg-orange-50 text-slate-900 font-semibold'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {err.code}
              </button>
            ))}
          </div>

          <div className="lg:col-span-7 p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="text-xs font-mono font-semibold text-red-700">
              {errors[selectedError].code}
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-900">
                {isHi ? 'Kyun aata hai:' : 'Why it happens:'}
              </div>
              <p className="text-sm text-slate-700 mt-0.5">
                {isHi ? errors[selectedError].causeHi : errors[selectedError].causeEn}
              </p>
            </div>
            <div className="pt-2 border-t border-slate-200">
              <div className="text-xs font-semibold text-emerald-800">
                {isHi ? 'Fix:' : 'How to fix:'}
              </div>
              <p className="text-sm text-slate-800 mt-0.5 font-medium">
                {isHi ? errors[selectedError].fixHi : errors[selectedError].fixEn}
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
