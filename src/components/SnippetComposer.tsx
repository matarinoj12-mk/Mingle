import React, { useMemo, useState } from 'react';
import { Send, Flame, Lock, Globe, EyeOff, ShieldAlert } from 'lucide-react';
import {
  ALLOWED_LANGUAGES,
  SNIPPET_LIMITS,
  type SnippetLanguage,
  type SnippetVisibility,
} from '../types';

export interface ComposePayload {
  title: string;
  content: string;
  language: SnippetLanguage | 'auto';
  visibility: SnippetVisibility;
  burnAfterRead: boolean;
  ttlHours: number | null;
  destination: 'firestore' | 'cli';
}

interface SnippetComposerProps {
  isSignedIn: boolean;
  initialTitle?: string;
  initialContent?: string;
  initialLanguage?: SnippetLanguage | 'auto';
  submitting: boolean;
  error: string | null;
  onSubmit: (payload: ComposePayload) => void;
  onCancel: () => void;
  onRequestSignIn: () => void;
}

export function SnippetComposer({
  isSignedIn,
  initialTitle = '',
  initialContent = '',
  initialLanguage = 'auto',
  submitting,
  error,
  onSubmit,
  onCancel,
  onRequestSignIn,
}: SnippetComposerProps) {
  const [title, setTitle] = useState(initialTitle);
  const [content, setContent] = useState(initialContent);
  const [language, setLanguage] = useState<SnippetLanguage | 'auto'>(initialLanguage);
  const [visibility, setVisibility] = useState<SnippetVisibility>('public');
  const [burnAfterRead, setBurnAfterRead] = useState(false);
  const [ttlHours, setTtlHours] = useState<number | null>(null);
  const [destination, setDestination] = useState<'firestore' | 'cli'>(
    isSignedIn ? 'firestore' : 'cli',
  );

  const effectiveDest = isSignedIn && !burnAfterRead && ttlHours === null ? destination : 'cli';
  const lineCount = content ? content.split(/\r?\n/).length : 0;
  const byteSize = new TextEncoder().encode(content).length;
  const overLimit = byteSize > SNIPPET_LIMITS.contentMax;

  const detectedSecrets = useMemo(() => {
    if (!content || visibility !== 'public') return [];
    const findings: string[] = [];
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(content)) findings.push('Private Key block');
    if (/\b(AKIA|ASIA)[A-Z0-9]{16}\b/.test(content)) findings.push('AWS Access Key ID');
    if (/\bgh[pousr]_[A-Za-z0-9]{20,}\b/.test(content)) findings.push('GitHub Token');
    if (/\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/.test(content)) findings.push('Secret API Key');
    if (/\bAIza[0-9A-Za-z_-]{35}\b/.test(content)) findings.push('Google API Key');
    if (/\bxox[baprs]-[0-9A-Za-z-]{10,}\b/.test(content)) findings.push('Slack Token');
    if (/\bBearer\s+[A-Za-z0-9._-]{24,}\b/.test(content)) findings.push('Bearer Token');
    if (/^(?:DATABASE_URL|SECRET_KEY|API_SECRET|PRIVATE_KEY|PASSWORD)\s*=\s*\S+/m.test(content)) {
      findings.push('Sensitive Env Assignment');
    }
    return findings;
  }, [content, visibility]);

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!submitting && content.trim() && !overLimit) {
        onSubmit({
          title: title.trim(),
          content,
          language,
          visibility: effectiveDest === 'cli' && visibility === 'private' ? 'unlisted' : visibility,
          burnAfterRead,
          ttlHours,
          destination: effectiveDest,
        });
      }
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const next = content.slice(0, start) + '  ' + content.slice(end);
      setContent(next);
      requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      });
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim() || overLimit || submitting) return;
    onSubmit({
      title: title.trim(),
      content,
      language,
      visibility: effectiveDest === 'cli' && visibility === 'private' ? 'unlisted' : visibility,
      burnAfterRead,
      ttlHours,
      destination: effectiveDest,
    });
  };

  return (
    <form
      onSubmit={handleFormSubmit}
      className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#0A0D12]"
    >
      {/* Composer Header */}
      <div className="border-b border-[#1E2738] bg-[#10151E] px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h1 className="text-sm sm:text-base font-semibold text-slate-100">
            Compose Terminal Snippet
          </h1>
          <p className="text-xs text-slate-400">
            Paste code or plain text, press <code className="text-slate-200">Ctrl+Enter</code> to publish a shareable link and curl endpoint.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-2 text-xs font-medium bg-[#161D2B] hover:bg-[#1E2738] text-slate-300 border border-[#1E2738] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || !content.trim() || overLimit}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{submitting ? 'Publishing...' : 'Publish Snippet'}</span>
          </button>
        </div>
      </div>

      {/* Metadata Controls Row */}
      <div className="border-b border-[#1E2738] bg-[#0D1119] px-5 py-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        <div>
          <label htmlFor="snippet-title" className="block text-[11px] text-slate-400 mb-1">
            Filename or Title
          </label>
          <input
            id="snippet-title"
            type="text"
            maxLength={SNIPPET_LIMITS.titleMax}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. deploy.sh or auth-middleware.ts"
            className="w-full px-3 py-1.5 text-xs bg-[#10151E] border border-[#1E2738] focus:border-emerald-500/60 focus:outline-none rounded text-slate-100 placeholder:text-slate-600"
          />
        </div>

        <div>
          <label htmlFor="snippet-lang" className="block text-[11px] text-slate-400 mb-1">
            Language
          </label>
          <select
            id="snippet-lang"
            value={language}
            onChange={(e) => setLanguage(e.target.value as SnippetLanguage | 'auto')}
            className="w-full px-3 py-1.5 text-xs bg-[#10151E] border border-[#1E2738] focus:border-emerald-500/60 focus:outline-none rounded text-slate-100"
          >
            <option value="auto">Auto-detect</option>
            {ALLOWED_LANGUAGES.map((lang) => (
              <option key={lang} value={lang}>
                {lang}
              </option>
            ))}
          </select>
        </div>

        <div>
          <span className="block text-[11px] text-slate-400 mb-1">Visibility</span>
          <div className="flex items-center gap-1 p-0.5 bg-[#10151E] border border-[#1E2738] rounded">
            <button
              type="button"
              onClick={() => setVisibility('public')}
              className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                visibility === 'public'
                  ? 'bg-[#161D2B] text-emerald-400 font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Globe className="w-3 h-3" aria-hidden="true" />
              <span>Public</span>
            </button>
            <button
              type="button"
              onClick={() => setVisibility('unlisted')}
              className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                visibility === 'unlisted'
                  ? 'bg-[#161D2B] text-amber-300 font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <EyeOff className="w-3 h-3" aria-hidden="true" />
              <span>Unlisted</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (!isSignedIn) {
                  onRequestSignIn();
                  return;
                }
                setBurnAfterRead(false);
                setTtlHours(null);
                setDestination('firestore');
                setVisibility('private');
              }}
              className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                visibility === 'private'
                  ? 'bg-[#161D2B] text-sky-300 font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title={isSignedIn ? 'Only visible in your Vault' : 'Sign in to save private snippets'}
            >
              <Lock className="w-3 h-3" aria-hidden="true" />
              <span>Private</span>
            </button>
          </div>
        </div>

        <div>
          <span className="block text-[11px] text-slate-400 mb-1">Retention & Storage</span>
          <div className="flex items-center gap-2">
            <select
              aria-label="Retention TTL"
              value={ttlHours === null ? 'none' : String(ttlHours)}
              onChange={(e) => {
                const v = e.target.value;
                setTtlHours(v === 'none' ? null : Number(v));
              }}
              disabled={visibility === 'private'}
              className="flex-1 px-2.5 py-1.5 text-xs bg-[#10151E] border border-[#1E2738] focus:border-emerald-500/60 focus:outline-none rounded text-slate-100 disabled:opacity-50"
            >
              <option value="none">Keep ({isSignedIn ? 'Vault' : 'Stream'})</option>
              <option value="1">Expire in 1 hour</option>
              <option value="24">Expire in 24 hours</option>
              <option value="168">Expire in 7 days</option>
            </select>

            <button
              type="button"
              onClick={() => setBurnAfterRead((prev) => !prev)}
              disabled={visibility === 'private'}
              aria-pressed={burnAfterRead}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                burnAfterRead
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-[#10151E] border-[#1E2738] text-slate-400 hover:text-slate-200'
              }`}
              title="Delete immediately after first read"
            >
              <Flame className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Burn</span>
            </button>
          </div>
        </div>
      </div>

      {/* Optional Storage Destination Bar for Signed-in Users */}
      {isSignedIn && visibility !== 'private' && !burnAfterRead && ttlHours === null && (
        <div className="border-b border-[#1E2738] bg-[#0A0D12] px-5 py-2 flex items-center justify-between gap-4 text-xs text-slate-400">
          <span>
            Storage target:{' '}
            <strong className="text-slate-200 font-medium">
              {destination === 'firestore' ? 'Persistent Cloud Vault' : 'Ephemeral CLI Stream'}
            </strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDestination('firestore')}
              className={`px-2.5 py-1 rounded text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                destination === 'firestore'
                  ? 'bg-[#161D2B] text-emerald-400 border border-[#1E2738]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Cloud Vault
            </button>
            <button
              type="button"
              onClick={() => setDestination('cli')}
              className={`px-2.5 py-1 rounded text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                destination === 'cli'
                  ? 'bg-[#161D2B] text-emerald-400 border border-[#1E2738]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              CLI Stream
            </button>
          </div>
        </div>
      )}

      {detectedSecrets.length > 0 && (
        <div className="mx-5 mt-3 px-4 py-2.5 bg-amber-950/35 border border-amber-500/40 rounded flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-amber-200">
          <div className="flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Possible sensitive credential detected ({detectedSecrets.join(', ')}) in a Public snippet.
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setVisibility('unlisted');
              setBurnAfterRead(true);
            }}
            className="px-3 py-1.5 text-xs font-medium bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-center"
          >
            Switch to Unlisted + Burn
          </button>
        </div>
      )}

      {error && (
        <div className="mx-5 mt-3 px-4 py-2.5 bg-rose-950/40 border border-rose-500/40 rounded text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Editor Canvas */}
      <div className="flex-1 flex flex-col min-h-0 p-5">
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onKeyDown={handleTextareaKeyDown}
          placeholder="# Paste code, logs, stack traces, JSON, or plain text here..."
          aria-label="Snippet content editor"
          spellCheck={false}
          autoFocus
          className="flex-1 w-full min-h-[280px] p-4 bg-[#10151E] border border-[#1E2738] focus:border-emerald-500/60 focus:outline-none rounded font-mono text-[13px] leading-[1.65] text-slate-100 placeholder:text-slate-600 resize-none"
        />

        <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500 tabular-nums">
          <span>
            {lineCount} ln · {byteSize.toLocaleString()} / {SNIPPET_LIMITS.contentMax.toLocaleString()} bytes
            {overLimit && <span className="text-rose-400 ml-2">Exceeds size limit</span>}
          </span>
          <span>Tab inserts 2 spaces · Ctrl+Enter publishes</span>
        </div>
      </div>
    </form>
  );
}
