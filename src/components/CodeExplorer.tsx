import {useState} from 'react';
import {Check, Copy, Download, FileCode2} from 'lucide-react';
import {buildCloudflareTemplates} from '../data/cloudflareTemplates';
import type {CloudflareConfigParams} from '../data/cloudflareTemplates';
import type {Lang} from '../types/auth';

interface CodeExplorerProps {
  lang: Lang;
  cfConfig: CloudflareConfigParams;
  onChangeConfig: (next: CloudflareConfigParams) => void;
  onDownloadZip: () => void;
}

export function CodeExplorer({
  lang,
  cfConfig,
  onChangeConfig,
  onDownloadZip,
}: CodeExplorerProps) {
  const templates = buildCloudflareTemplates(cfConfig);
  const [activeId, setActiveId] = useState(templates[2].id); // Default to worker/src/index.ts
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const isHi = lang === 'hi';

  const activeFile = templates.find((t) => t.id === activeId) || templates[0];

  const handleCopy = async () => {
    await navigator.clipboard.writeText(activeFile.content);
    setCopiedId(activeFile.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const lines = activeFile.content.split('\n');

  return (
    <div className="space-y-6">
      {/* Parameter Customizer Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {isHi
                ? 'Apne Cloudflare URLs & D1 Naam Daalo (Code Auto-Update Hoga)'
                : 'Customize Your Cloudflare URLs & D1 Binding'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isHi
                ? 'Note: GOOGLE_CLIENT_SECRET yahan nahi daalna — woh sirf terminal mein `wrangler secret put` se jayega.'
                : 'Note: Never put GOOGLE_CLIENT_SECRET in config files — set it via `wrangler secret put`.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onDownloadZip}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isHi ? 'Download Full Starter (.zip)' : 'Download Starter (.zip)'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Worker URL</label>
            <input
              type="url"
              value={cfConfig.workerUrl}
              onChange={(e) => onChangeConfig({...cfConfig, workerUrl: e.target.value})}
              className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Pages URL</label>
            <input
              type="url"
              value={cfConfig.pagesUrl}
              onChange={(e) => onChangeConfig({...cfConfig, pagesUrl: e.target.value})}
              className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">D1 Database Name</label>
            <input
              type="text"
              value={cfConfig.d1DatabaseName}
              onChange={(e) => onChangeConfig({...cfConfig, d1DatabaseName: e.target.value})}
              className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Google Client ID (Public)
            </label>
            <input
              type="text"
              value={cfConfig.googleClientIdExample}
              onChange={(e) => onChangeConfig({...cfConfig, googleClientIdExample: e.target.value})}
              className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500/30 focus:border-orange-500"
            />
          </div>
        </div>
      </section>

      {/* File Tree + Code Viewer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-3 space-y-1">
          <div className="px-2.5 py-1.5 text-xs font-semibold text-slate-500">
            {isHi ? 'Project Files (6)' : 'Project Files (6)'}
          </div>
          {templates.map((file) => {
            const active = file.id === activeFile.id;
            return (
              <button
                key={file.id}
                type="button"
                onClick={() => setActiveId(file.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate font-mono">{file.path}</span>
              </button>
            );
          })}
        </aside>

        <section className="lg:col-span-9 bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-mono font-semibold text-white truncate">
                {activeFile.path}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {isHi ? activeFile.descriptionHi : activeFile.descriptionEn}
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedId === activeFile.id ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy File</span>
                </>
              )}
            </button>
          </div>

          <div className="p-4 overflow-x-auto max-h-[560px] overflow-y-auto">
            <table className="w-full border-collapse text-xs font-mono leading-relaxed">
              <tbody>
                {lines.map((line, i) => (
                  <tr key={i} className="hover:bg-slate-800/50">
                    <td className="select-none pr-4 text-right text-slate-600 tabular-nums w-10 align-top">
                      {i + 1}
                    </td>
                    <td className="text-slate-100 whitespace-pre align-top">{line || ' '}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
