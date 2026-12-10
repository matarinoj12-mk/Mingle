import React, { useState } from 'react';
import { Copy, Check, Terminal } from 'lucide-react';

interface CliGuideProps {
  onComposeNew: () => void;
}

export function CliGuide({ onComposeNew }: CliGuideProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-portal.run.app';

  const snippets = [
    {
      id: 'pipe',
      title: '01. Pipe Command Output or Stdin',
      description: 'Send stdout from any command straight to ttybin and receive a shareable URL in one line.',
      command: `echo "hello from terminal" | curl -sS --data-binary @- ${origin}/api/paste`,
    },
    {
      id: 'file',
      title: '02. Upload a Local Source File',
      description: 'Preserve the filename for automatic language detection in the portal.',
      command: `curl -sS --data-binary @script.py "${origin}/api/paste?title=script.py"`,
    },
    {
      id: 'burn',
      title: '03. Create a Burn-After-Read Secret Paste',
      description: 'Automatically destroy the snippet on the server as soon as it is fetched once.',
      command: `cat .env.sample | curl -sS --data-binary @- "${origin}/api/paste?visibility=unlisted&burn=1"`,
    },
    {
      id: 'fetch',
      title: '04. Fetch Raw Code Back to Stdout',
      description: 'Retrieve plain text without HTML chrome—ready to pipe into pbcopy, jq, or python3.',
      command: `curl -sS ${origin}/raw/welcome`,
    },
    {
      id: 'helper',
      title: '05. Install the Shell Helper Function',
      description: 'Load the ttybin function into your current zsh or bash session to share files via `ttybin file.ts`.',
      command: `source <(curl -sS ${origin}/cli)`,
    },
  ];

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Fallback ignored
    }
  };

  return (
    <div className="flex-1 overflow-auto bg-[#0A0D12] p-6 sm:p-8">
      <div className="max-w-3xl space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-[#1E2738]">
          <div className="space-y-1.5">
            <h1 className="text-xl font-semibold text-slate-100">
              Terminal CLI Reference
            </h1>
            <p className="text-xs text-slate-400 leading-relaxed max-w-xl">
              Share and retrieve code snippets without leaving your shell. All terminal endpoints return plain text automatically when called from curl, wget, or HTTPie.
            </p>
          </div>
          <button
            type="button"
            onClick={onComposeNew}
            className="px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-slate-950 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Compose in Browser
          </button>
        </div>

        <div className="space-y-6">
          {snippets.map((item) => (
            <section
              key={item.id}
              className="bg-[#10151E] border border-[#1E2738] rounded-md p-5 space-y-3"
            >
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-slate-100">{item.title}</h2>
                <p className="text-xs text-slate-400 leading-relaxed">{item.description}</p>
              </div>

              <div className="flex items-center justify-between gap-3 bg-[#0A0D12] border border-[#1E2738] rounded px-3.5 py-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  <code className="text-xs text-slate-200 overflow-x-auto whitespace-nowrap">
                    {item.command}
                  </code>
                </div>

                <button
                  type="button"
                  onClick={() => handleCopy(item.id, item.command)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-[#161D2B] hover:bg-[#1E2738] text-slate-200 border border-[#1E2738] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedId === item.id ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  )}
                  <span>{copiedId === item.id ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
