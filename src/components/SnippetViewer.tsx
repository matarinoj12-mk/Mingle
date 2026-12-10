import React, { useState } from 'react';
import {
  Copy,
  Check,
  Terminal,
  Link2,
  ExternalLink,
  Trash2,
  GitFork,
  WrapText,
  Flame,
} from 'lucide-react';
import type { SnippetItem } from '../types';
import { HighlightedCode } from '../utils/highlight';

interface SnippetViewerProps {
  snippet: SnippetItem | null;
  loading: boolean;
  canDelete: boolean;
  wrap: boolean;
  onToggleWrap: () => void;
  onCopyContent: () => void;
  onCopyUrl: () => void;
  onCopyCurl: () => void;
  onFork: (snippet: SnippetItem) => void;
  onDelete: (snippet: SnippetItem) => void;
  onComposeNew: () => void;
  onOpenCliGuide: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function SnippetViewer({
  snippet,
  loading,
  canDelete,
  wrap,
  onToggleWrap,
  onCopyContent,
  onCopyUrl,
  onCopyCurl,
  onFork,
  onDelete,
  onComposeNew,
  onOpenCliGuide,
}: SnippetViewerProps) {
  const [copiedKey, setCopiedKey] = useState<'text' | 'url' | 'curl' | null>(null);

  const flashCopy = (key: 'text' | 'url' | 'curl', action: () => void) => {
    action();
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1500);
  };

  if (loading) {
    return (
      <div className="flex-1 p-6 space-y-3 bg-[#0A0D12]">
        <div className="h-6 w-64 bg-[#161D2B] rounded animate-pulse" />
        <div className="h-4 w-96 bg-[#161D2B] rounded animate-pulse" />
        <div className="mt-6 space-y-2">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="h-4 bg-[#10151E] rounded animate-pulse" style={{ width: `${60 + ((i * 17) % 35)}%` }} />
          ))}
        </div>
      </div>
    );
  }

  if (!snippet) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 bg-[#0A0D12]">
        <div className="max-w-md w-full bg-[#10151E] border border-[#1E2738] rounded-md p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-100">
            No Snippet Selected
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Pick an entry from the stream on the left, press <kbd className="px-1.5 py-0.5 bg-[#161D2B] border border-[#1E2738] rounded text-slate-200">n</kbd> to write a new snippet, or pipe text directly from your shell using <code className="text-emerald-400">curl</code>.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={onComposeNew}
              className="px-4 py-2 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-slate-950 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              New Snippet
            </button>
            <button
              type="button"
              onClick={onOpenCliGuide}
              className="px-4 py-2 text-xs font-medium bg-[#161D2B] hover:bg-[#1E2738] text-slate-200 border border-[#1E2738] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              CLI Guide
            </button>
          </div>
        </div>
      </div>
    );
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const rawPath = `/raw/${snippet.slug}`;
  const curlCmd = `curl -s ${origin}/raw/${snippet.slug}`;

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#0A0D12]">
      {/* Header Bar */}
      <div className="border-b border-[#1E2738] bg-[#10151E] px-5 py-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="text-sm sm:text-base font-semibold text-slate-100 truncate">
              {snippet.title}
            </h1>
            <span className="text-xs text-emerald-400 font-mono whitespace-nowrap shrink-0">
              /p/{snippet.slug}
            </span>
          </div>

          {/* Zero-pill metadata */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400 tabular-nums">
            <span>{snippet.language}</span>
            <span aria-hidden="true">·</span>
            <span>{snippet.lineCount} ln</span>
            <span aria-hidden="true">·</span>
            <span>{formatBytes(snippet.byteSize)}</span>
            <span aria-hidden="true">·</span>
            <span>{snippet.visibility}</span>
            <span aria-hidden="true">·</span>
            <span>@{snippet.ownerHandle}</span>
            <span aria-hidden="true">·</span>
            <span>{formatRelativeTime(snippet.createdAt)}</span>
            {snippet.burnAfterRead && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-amber-400">
                  <Flame className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Burned after read</span>
                </span>
              </>
            )}
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => flashCopy('text', onCopyContent)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#161D2B] hover:bg-[#1E2738] text-slate-200 border border-[#1E2738] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Copy raw content (y)"
          >
            {copiedKey === 'text' ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            )}
            <span>{copiedKey === 'text' ? 'Copied' : 'Copy Text'}</span>
          </button>

          <button
            type="button"
            onClick={() => flashCopy('url', onCopyUrl)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#161D2B] hover:bg-[#1E2738] text-slate-200 border border-[#1E2738] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Copy share URL (c)"
          >
            {copiedKey === 'url' ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            ) : (
              <Link2 className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            )}
            <span>{copiedKey === 'url' ? 'Copied URL' : 'Share Link'}</span>
          </button>

          <button
            type="button"
            onClick={() => flashCopy('curl', onCopyCurl)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#161D2B] hover:bg-[#1E2738] text-slate-200 border border-[#1E2738] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Copy curl command (x)"
          >
            {copiedKey === 'curl' ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            ) : (
              <Terminal className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            )}
            <span>{copiedKey === 'curl' ? 'Copied curl' : 'Copy curl'}</span>
          </button>

          <a
            href={rawPath}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#161D2B] hover:bg-[#1E2738] text-slate-200 border border-[#1E2738] rounded transition-colors whitespace-nowrap shrink-0"
            title="Open raw text"
          >
            <ExternalLink className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <span>Raw</span>
          </a>

          <button
            type="button"
            onClick={() => onFork(snippet)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#161D2B] hover:bg-[#1E2738] text-slate-200 border border-[#1E2738] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Fork into composer"
          >
            <GitFork className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <span>Fork</span>
          </button>

          <button
            type="button"
            onClick={onToggleWrap}
            aria-pressed={wrap}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              wrap
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                : 'bg-[#161D2B] hover:bg-[#1E2738] text-slate-300 border-[#1E2738]'
            }`}
            title="Toggle line wrap (w)"
          >
            <WrapText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Wrap</span>
          </button>

          {canDelete && (
            <button
              type="button"
              onClick={() => onDelete(snippet)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#161D2B] hover:bg-rose-950/60 text-rose-400 border border-[#1E2738] hover:border-rose-500/40 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Delete snippet"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Delete</span>
            </button>
          )}
        </div>
      </div>

      {/* Quick curl strip */}
      <div className="border-b border-[#1E2738] bg-[#0D1119] px-5 py-2 flex items-center justify-between gap-4 text-xs">
        <div className="flex items-center gap-2 min-w-0 text-slate-400">
          <span className="text-emerald-400 shrink-0">$</span>
          <code className="truncate text-slate-300 select-all">{curlCmd}</code>
        </div>
        <span className="hidden xl:inline-block text-[11px] text-slate-500 whitespace-nowrap shrink-0">
          j/k navigate · y copy · c link · x curl · w wrap · n new
        </span>
      </div>

      {/* Code Viewport */}
      <div className="flex-1 overflow-auto py-4">
        <HighlightedCode content={snippet.content} language={snippet.language} wrap={wrap} />
      </div>
    </div>
  );
}
