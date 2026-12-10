import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore';
import { Plus, RefreshCw, Search, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { auth, db, googleProvider } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import {
  ALLOWED_LANGUAGES,
  SNIPPET_LIMITS,
  type PortalView,
  type SnippetItem,
  type SnippetLanguage,
  type SnippetVisibility,
  type StreamFilter,
} from './types';
import { CommandBar } from './components/CommandBar';
import { SnippetViewer } from './components/SnippetViewer';
import { SnippetComposer, type ComposePayload } from './components/SnippetComposer';
import { CliGuide } from './components/CliGuide';
import { PublicInspector } from './components/PublicInspector';

function generateClientSlug(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  let slug = '';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < 6; i++) {
    slug += alphabet[bytes[i] % alphabet.length];
  }
  return slug;
}

function detectLanguageClient(content: string, title?: string): SnippetLanguage {
  if (title) {
    const lower = title.toLowerCase();
    if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
    if (lower.endsWith('.js') || lower.endsWith('.jsx') || lower.endsWith('.mjs')) return 'javascript';
    if (lower.endsWith('.py')) return 'python';
    if (lower.endsWith('.rs')) return 'rust';
    if (lower.endsWith('.go')) return 'go';
    if (lower.endsWith('.sh') || lower.endsWith('.zsh') || lower.endsWith('.bash')) return 'bash';
    if (lower.endsWith('.json')) return 'json';
    if (lower.endsWith('.sql')) return 'sql';
    if (lower.endsWith('.yml') || lower.endsWith('.yaml')) return 'yaml';
    if (lower.endsWith('.md')) return 'markdown';
    if (lower.endsWith('.css')) return 'css';
    if (lower.endsWith('.html')) return 'html';
    if (lower.endsWith('.diff') || lower.endsWith('.patch')) return 'diff';
  }
  const trimmed = content.trim();
  if (trimmed.startsWith('#!/bin/bash') || trimmed.startsWith('#!/usr/bin/env bash')) return 'bash';
  if (/\bdef\s+\w+\(.*\):/.test(trimmed)) return 'python';
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch {
      // Not valid JSON
    }
  }
  if (/\b(interface|type)\s+\w+\s*[={]/.test(trimmed) || /:\s*(string|number|boolean)\b/.test(trimmed)) {
    return 'typescript';
  }
  if (/^(SELECT|INSERT|UPDATE|DELETE|CREATE TABLE|WITH)\b/i.test(trimmed)) return 'sql';
  if (/^(diff --git|---\s|@@\s)/m.test(trimmed)) return 'diff';
  return 'plaintext';
}

function deriveHandle(user: User): string {
  const raw = user.displayName || user.email?.split('@')[0] || 'dev';
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SNIPPET_LIMITS.handleMax);
  return cleaned || 'dev';
}

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function mapFirestoreDoc(id: string, data: Record<string, unknown>): SnippetItem {
  const lang = String(data.language || 'plaintext') as SnippetLanguage;
  const vis = String(data.visibility || 'public') as SnippetVisibility;
  return {
    slug: String(data.slug || id),
    title: String(data.title || id),
    content: String(data.content || ''),
    language: ALLOWED_LANGUAGES.includes(lang) ? lang : 'plaintext',
    visibility: vis === 'private' || vis === 'unlisted' ? vis : 'public',
    burnAfterRead: false,
    lineCount: Number(data.lineCount || 1),
    byteSize: Number(data.byteSize || 0),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
    source: 'firestore',
    ownerId: typeof data.ownerId === 'string' ? data.ownerId : undefined,
    ownerHandle: String(data.ownerHandle || 'vault'),
  };
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [view, setView] = useState<PortalView>('stream');
  const [filter, setFilter] = useState<StreamFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [cliSnippets, setCliSnippets] = useState<SnippetItem[]>([]);
  const [publicVaultSnippets, setPublicVaultSnippets] = useState<SnippetItem[]>([]);
  const [myVaultSnippets, setMyVaultSnippets] = useState<SnippetItem[]>([]);
  const [deleteTokens, setDeleteTokens] = useState<Record<string, string>>({});

  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [directSnippet, setDirectSnippet] = useState<SnippetItem | null>(null);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [composeError, setComposeError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [wrap, setWrap] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const [forkDraft, setForkDraft] = useState<{
    title: string;
    content: string;
    language: SnippetLanguage | 'auto';
  } | null>(null);
  const [inspectTarget, setInspectTarget] = useState<string | null>(null);

  const commandInputRef = useRef<HTMLInputElement | null>(null);

  const showStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((curr) => (curr === msg ? null : curr));
    }, 3000);
  }, []);

  // Auth listener & profile sync
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);

      if (nextUser && nextUser.emailVerified) {
        const profileRef = doc(db, 'users', nextUser.uid);
        try {
          const snap = await getDoc(profileRef);
          if (!snap.exists()) {
            await setDoc(profileRef, {
              uid: nextUser.uid,
              handle: deriveHandle(nextUser),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${nextUser.uid}`);
        }
      }
    });
    return unsub;
  }, []);

  // Load CLI stream + public Firestore snippets
  const loadSnippets = useCallback(async () => {
    setLoading(true);
    try {
      const cliPromise = fetch('/api/pastes')
        .then((r) => (r.ok ? r.json() : { pastes: [] }))
        .then((d) => (Array.isArray(d.pastes) ? (d.pastes as SnippetItem[]) : []))
        .catch(() => [] as SnippetItem[]);

      const publicVaultPromise = (async () => {
        try {
          const q = query(
            collection(db, 'snippets'),
            where('visibility', '==', 'public'),
            limit(30),
          );
          const snap = await getDocs(q);
          return snap.docs.map((d) => mapFirestoreDoc(d.id, d.data() as Record<string, unknown>));
        } catch (err) {
          handleFirestoreError(err, OperationType.LIST, 'snippets');
        }
      })();

      const [cliItems, publicItems] = await Promise.all([cliPromise, publicVaultPromise]);
      setCliSnippets(cliItems);
      setPublicVaultSnippets(publicItems);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMyVault = useCallback(async (uid: string) => {
    try {
      const q = query(collection(db, 'snippets'), where('ownerId', '==', uid), limit(40));
      const snap = await getDocs(q);
      const items = snap.docs.map((d) =>
        mapFirestoreDoc(d.id, d.data() as Record<string, unknown>),
      );
      setMyVaultSnippets(items);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'snippets');
    }
  }, []);

  useEffect(() => {
    void loadSnippets();
  }, [loadSnippets]);

  useEffect(() => {
    if (!authReady) return;
    if (user) {
      void loadMyVault(user.uid);
    } else {
      setMyVaultSnippets([]);
    }
  }, [authReady, user, loadMyVault]);

  // Open snippet by slug (handles /p/:slug deep links and `open <slug>`)
  const openBySlug = useCallback(
    async (slug: string) => {
      const clean = slug.trim();
      if (!SNIPPET_LIMITS.slugPattern.test(clean)) {
        showStatus('Invalid snippet slug');
        return;
      }

      // Check already loaded items first
      const combined = [...myVaultSnippets, ...publicVaultSnippets, ...cliSnippets];
      const existing = combined.find((s) => s.slug === clean);
      if (existing) {
        setDirectSnippet(existing);
        setSelectedSlug(clean);
        setView('stream');
        window.history.replaceState(null, '', `/p/${clean}`);
        return;
      }

      // Try server API (handles CLI pastes & public/unlisted Firestore REST)
      try {
        const res = await fetch(`/api/pastes/${encodeURIComponent(clean)}`);
        if (res.ok) {
          const data = (await res.json()) as { paste?: SnippetItem };
          if (data.paste) {
            setDirectSnippet(data.paste);
            setSelectedSlug(clean);
            setView('stream');
            window.history.replaceState(null, '', `/p/${clean}`);
            if (data.paste.burnAfterRead) {
              setCliSnippets((prev) => prev.filter((p) => p.slug !== clean));
            }
            return;
          }
        }
      } catch {
        // Continue to direct Firestore lookup if signed in
      }

      if (auth.currentUser) {
        try {
          const snap = await getDoc(doc(db, 'snippets', clean));
          if (snap.exists()) {
            const item = mapFirestoreDoc(snap.id, snap.data() as Record<string, unknown>);
            setDirectSnippet(item);
            setSelectedSlug(clean);
            setView('stream');
            window.history.replaceState(null, '', `/p/${clean}`);
            return;
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `snippets/${clean}`);
        }
      }

      showStatus(`Snippet "${clean}" not found`);
    },
    [cliSnippets, myVaultSnippets, publicVaultSnippets, showStatus],
  );

  // Initial URL deep link check (/p/:slug)
  useEffect(() => {
    const match = window.location.pathname.match(/^\/p\/([a-zA-Z0-9_-]{3,32})$/);
    if (match) {
      void openBySlug(match[1]);
    }
  }, [openBySlug]);

  // Merged and deduplicated snippet list
  const allSnippets = useMemo(() => {
    const map = new Map<string, SnippetItem>();
    for (const s of cliSnippets) map.set(s.slug, s);
    for (const s of publicVaultSnippets) map.set(s.slug, s);
    for (const s of myVaultSnippets) map.set(s.slug, s);
    if (directSnippet && !map.has(directSnippet.slug)) {
      map.set(directSnippet.slug, directSnippet);
    }
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }, [cliSnippets, publicVaultSnippets, myVaultSnippets, directSnippet]);

  const filteredSnippets = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    return allSnippets.filter((s) => {
      if (view === 'vault' || filter === 'mine') {
        if (!user || s.ownerId !== user.uid) return false;
      } else if (filter === 'cli') {
        if (s.source !== 'cli') return false;
      } else if (filter === 'public') {
        if (s.visibility !== 'public') return false;
      }

      if (!term) return true;
      return (
        s.title.toLowerCase().includes(term) ||
        s.slug.toLowerCase().includes(term) ||
        s.language.toLowerCase().includes(term) ||
        s.content.toLowerCase().includes(term)
      );
    });
  }, [allSnippets, filter, searchQuery, user, view]);

  // Auto-select first snippet when list arrives and none is selected
  useEffect(() => {
    if (!selectedSlug && filteredSnippets.length > 0 && view === 'stream') {
      setSelectedSlug(filteredSnippets[0].slug);
    }
  }, [filteredSnippets, selectedSlug, view]);

  const activeSnippet = useMemo(() => {
    if (directSnippet && directSnippet.slug === selectedSlug) return directSnippet;
    return allSnippets.find((s) => s.slug === selectedSlug) || null;
  }, [allSnippets, directSnippet, selectedSlug]);

  const handleSignIn = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      showStatus('Signed in with Google');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled';
      showStatus(msg);
    }
  }, [showStatus]);

  const handleSignOut = useCallback(async () => {
    await signOut(auth);
    if (view === 'vault') setView('stream');
    showStatus('Signed out');
  }, [showStatus, view]);

  const handleCopyText = useCallback(async () => {
    if (!activeSnippet) return;
    await navigator.clipboard.writeText(activeSnippet.content);
    showStatus(`Copied ${activeSnippet.slug} text`);
  }, [activeSnippet, showStatus]);

  const handleCopyUrl = useCallback(async () => {
    if (!activeSnippet) return;
    const url = `${window.location.origin}/p/${activeSnippet.slug}`;
    await navigator.clipboard.writeText(url);
    showStatus(`Copied ${url}`);
  }, [activeSnippet, showStatus]);

  const handleCopyCurl = useCallback(async () => {
    if (!activeSnippet) return;
    const cmd = `curl -s ${window.location.origin}/raw/${activeSnippet.slug}`;
    await navigator.clipboard.writeText(cmd);
    showStatus('Copied curl command');
  }, [activeSnippet, showStatus]);

  const handleSelectSnippet = useCallback((item: SnippetItem) => {
    setDirectSnippet(item);
    setSelectedSlug(item.slug);
    setView('stream');
    window.history.replaceState(null, '', `/p/${item.slug}`);
  }, []);

  const handleCreateSnippet = useCallback(
    async (payload: ComposePayload) => {
      setComposeError(null);
      const trimmedTitle = (payload.title || `snippet-${Date.now().toString(36).slice(-4)}.txt`)
        .trim()
        .slice(0, SNIPPET_LIMITS.titleMax);

      const byteSize = new TextEncoder().encode(payload.content).length;
      if (byteSize < SNIPPET_LIMITS.contentMin || byteSize > SNIPPET_LIMITS.contentMax) {
        setComposeError(`Content must be between 1 and ${SNIPPET_LIMITS.contentMax} bytes.`);
        return;
      }

      const resolvedLang: SnippetLanguage =
        payload.language === 'auto'
          ? detectLanguageClient(payload.content, trimmedTitle)
          : payload.language;

      setSubmitting(true);
      try {
        if (payload.destination === 'firestore' && user && user.emailVerified) {
          const slug = generateClientSlug();
          const lineCount = Math.min(payload.content.split(/\r?\n/).length, 50000);
          const ownerHandle = deriveHandle(user);

          const docPayload = {
            slug,
            title: trimmedTitle,
            content: payload.content,
            language: ALLOWED_LANGUAGES.includes(resolvedLang) ? resolvedLang : 'plaintext',
            visibility: payload.visibility,
            ownerId: user.uid,
            ownerHandle,
            lineCount,
            byteSize,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };

          try {
            await setDoc(doc(db, 'snippets', slug), docPayload);
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, `snippets/${slug}`);
          }

          const createdItem: SnippetItem = {
            slug,
            title: trimmedTitle,
            content: payload.content,
            language: docPayload.language,
            visibility: payload.visibility,
            burnAfterRead: false,
            lineCount,
            byteSize,
            createdAt: new Date().toISOString(),
            source: 'firestore',
            ownerId: user.uid,
            ownerHandle,
          };

          if (payload.visibility === 'public') {
            setPublicVaultSnippets((prev) => [createdItem, ...prev]);
          }
          setMyVaultSnippets((prev) => [createdItem, ...prev]);
          setForkDraft(null);
          handleSelectSnippet(createdItem);
          showStatus(`Published /p/${slug} to Vault`);
        } else {
          const res = await fetch('/api/paste', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: trimmedTitle,
              content: payload.content,
              language: resolvedLang,
              visibility: payload.visibility === 'private' ? 'unlisted' : payload.visibility,
              burnAfterRead: payload.burnAfterRead,
              ttlHours: payload.ttlHours,
            }),
          });
          if (!res.ok) {
            const errData = (await res.json().catch(() => ({}))) as { error?: string };
            throw new Error(errData.error || 'Failed to publish snippet.');
          }
          const data = (await res.json()) as {
            paste: SnippetItem;
            deleteToken?: string;
          };
          if (data.deleteToken) {
            setDeleteTokens((prev) => ({ ...prev, [data.paste.slug]: data.deleteToken! }));
          }
          if (data.paste.visibility === 'public') {
            setCliSnippets((prev) => [data.paste, ...prev]);
          }
          setForkDraft(null);
          handleSelectSnippet(data.paste);
          showStatus(`Published /p/${data.paste.slug}`);
        }
      } catch (err) {
        setComposeError(err instanceof Error ? err.message : 'Unable to publish snippet.');
      } finally {
        setSubmitting(false);
      }
    },
    [handleSelectSnippet, showStatus, user],
  );

  const handleDeleteSnippet = useCallback(
    async (snippet: SnippetItem) => {
      if (snippet.source === 'firestore') {
        if (!user || snippet.ownerId !== user.uid) return;
        try {
          await deleteDoc(doc(db, 'snippets', snippet.slug));
          setMyVaultSnippets((prev) => prev.filter((s) => s.slug !== snippet.slug));
          setPublicVaultSnippets((prev) => prev.filter((s) => s.slug !== snippet.slug));
          if (selectedSlug === snippet.slug) {
            setSelectedSlug(null);
            setDirectSnippet(null);
            window.history.replaceState(null, '', '/');
          }
          showStatus(`Deleted /p/${snippet.slug}`);
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `snippets/${snippet.slug}`);
        }
      } else {
        const token = deleteTokens[snippet.slug];
        if (!token) return;
        const res = await fetch(`/api/pastes/${encodeURIComponent(snippet.slug)}`, {
          method: 'DELETE',
          headers: { 'x-delete-token': token },
        });
        if (res.ok) {
          setCliSnippets((prev) => prev.filter((s) => s.slug !== snippet.slug));
          if (selectedSlug === snippet.slug) {
            setSelectedSlug(null);
            setDirectSnippet(null);
            window.history.replaceState(null, '', '/');
          }
          showStatus(`Deleted /p/${snippet.slug}`);
        }
      }
    },
    [deleteTokens, selectedSlug, showStatus, user],
  );

  const handleFork = useCallback((snippet: SnippetItem) => {
    setForkDraft({
      title: `fork-${snippet.title}`,
      content: snippet.content,
      language: snippet.language,
    });
    setComposeError(null);
    setView('compose');
  }, []);

  const handleExecuteCommand = useCallback(
    (rawCommand: string) => {
      const trimmed = rawCommand.trim();
      const lower = trimmed.toLowerCase();

      if (lower === 'new' || lower === 'compose') {
        setForkDraft(null);
        setComposeError(null);
        setView('compose');
        return;
      }
      if (lower === 'ls' || lower === 'stream') {
        setView('stream');
        setSearchQuery('');
        return;
      }
      if (lower === 'vault') {
        if (!user) {
          void handleSignIn();
        } else {
          setView('vault');
        }
        return;
      }
      if (lower === 'cli' || lower === 'help') {
        setView('cli');
        return;
      }
      if (lower === 'inspect') {
        setView('inspect');
        return;
      }
      if (lower.startsWith('inspect ')) {
        setInspectTarget(trimmed.slice(8).trim());
        setView('inspect');
        return;
      }
      if (lower === 'clear') {
        setSearchQuery('');
        showStatus('Cleared filter');
        return;
      }
      if (lower === 'yank' || lower === 'copy') {
        void handleCopyText();
        return;
      }
      if (lower === 'curl') {
        void handleCopyCurl();
        return;
      }
      if (lower === 'login') {
        void handleSignIn();
        return;
      }
      if (lower === 'logout') {
        void handleSignOut();
        return;
      }
      if (lower.startsWith('open ')) {
        void openBySlug(trimmed.slice(5));
        return;
      }
      if (trimmed.startsWith('/')) {
        setSearchQuery(trimmed.slice(1));
        setView('stream');
        return;
      }
      if (lower.startsWith('find ')) {
        setSearchQuery(trimmed.slice(5));
        setView('stream');
        return;
      }

      // Direct slug fallback if user typed a valid slug
      if (SNIPPET_LIMITS.slugPattern.test(trimmed) && trimmed.length >= 3) {
        void openBySlug(trimmed);
        return;
      }

      showStatus(`Unknown command: ${trimmed}`);
    },
    [handleCopyCurl, handleCopyText, handleSignIn, handleSignOut, openBySlug, showStatus, user],
  );

  // Global keyboard shortcuts when not typing in inputs/textareas
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (isInput) return;

      if (e.key === '/' || e.key === ':') {
        e.preventDefault();
        commandInputRef.current?.focus();
        return;
      }
      if (e.key === 'n') {
        e.preventDefault();
        setForkDraft(null);
        setComposeError(null);
        setView('compose');
        return;
      }
      if (e.key === '1') {
        setView('stream');
        return;
      }
      if (e.key === '2') {
        setView('compose');
        return;
      }
      if (e.key === '3') {
        setView('cli');
        return;
      }
      if (e.key === '4') {
        if (user) setView('vault');
        return;
      }
      if (e.key === '5') {
        setView('inspect');
        return;
      }
      if (e.key === 'w') {
        setWrap((prev) => !prev);
        return;
      }
      if (e.key === 'y') {
        void handleCopyText();
        return;
      }
      if (e.key === 'c') {
        void handleCopyUrl();
        return;
      }
      if (e.key === 'x') {
        void handleCopyCurl();
        return;
      }
      if (e.key === 'j' || e.key === 'ArrowDown') {
        if (filteredSnippets.length === 0) return;
        e.preventDefault();
        const idx = filteredSnippets.findIndex((s) => s.slug === selectedSlug);
        const nextIdx = idx < 0 ? 0 : Math.min(idx + 1, filteredSnippets.length - 1);
        handleSelectSnippet(filteredSnippets[nextIdx]);
        return;
      }
      if (e.key === 'k' || e.key === 'ArrowUp') {
        if (filteredSnippets.length === 0) return;
        e.preventDefault();
        const idx = filteredSnippets.findIndex((s) => s.slug === selectedSlug);
        const nextIdx = idx <= 0 ? 0 : idx - 1;
        handleSelectSnippet(filteredSnippets[nextIdx]);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    filteredSnippets,
    handleCopyCurl,
    handleCopyText,
    handleCopyUrl,
    handleSelectSnippet,
    selectedSlug,
    user,
  ]);

  const canDeleteActive = Boolean(
    activeSnippet &&
      ((activeSnippet.source === 'firestore' && user && activeSnippet.ownerId === user.uid) ||
        (activeSnippet.source === 'cli' && deleteTokens[activeSnippet.slug])),
  );

  return (
    <div className="h-screen flex flex-col bg-[#0A0D12] text-[#E2E8F0] overflow-hidden">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="flex items-center justify-between gap-8 px-4 sm:px-6 py-3 border-b border-[#1E2738] bg-[#10151E] shrink-0">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => {
            setView('stream');
            window.history.replaceState(null, '', '/');
          }}
          className="text-base font-bold tracking-tight text-slate-100 hover:text-emerald-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          ttybin
        </button>

        {/* Zone 2: 4 concise single-line nav links */}
        <nav className="hidden md:flex items-center gap-6 text-xs font-medium">
          <button
            type="button"
            onClick={() => setView('stream')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              view === 'stream'
                ? 'text-emerald-400 underline underline-offset-8 decoration-emerald-400'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Stream
          </button>
          <button
            type="button"
            onClick={() => {
              setForkDraft(null);
              setComposeError(null);
              setView('compose');
            }}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              view === 'compose'
                ? 'text-emerald-400 underline underline-offset-8 decoration-emerald-400'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Compose
          </button>
          <button
            type="button"
            onClick={() => setView('cli')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              view === 'cli'
                ? 'text-emerald-400 underline underline-offset-8 decoration-emerald-400'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            CLI Guide
          </button>
          <button
            type="button"
            onClick={() => {
              if (!user) {
                void handleSignIn();
                return;
              }
              setView('vault');
            }}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              view === 'vault'
                ? 'text-emerald-400 underline underline-offset-8 decoration-emerald-400'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Vault
          </button>
          <button
            type="button"
            onClick={() => setView('inspect')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              view === 'inspect'
                ? 'text-emerald-400 underline underline-offset-8 decoration-emerald-400'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Inspect
          </button>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={handleSignOut}
              className="px-3.5 py-1.5 text-xs font-medium bg-[#161D2B] hover:bg-[#1E2738] text-slate-200 border border-[#1E2738] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign Out ({deriveHandle(user)})
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSignIn}
              className="px-4 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-slate-950 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
          )}
        </div>
      </header>

      {/* Interactive Terminal Command Bar */}
      <CommandBar
        inputRef={commandInputRef}
        onExecute={handleExecuteCommand}
        onLiveSearch={(term) => setSearchQuery(term)}
        statusMessage={statusMessage}
      />

      {/* Workspace Split Layout */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Explorer Pane */}
        {sidebarOpen && (
          <aside className="w-full sm:w-80 lg:w-[340px] border-r border-[#1E2738] bg-[#0D1119] flex flex-col shrink-0 min-h-0">
            {/* Explorer Toolbar */}
            <div className="p-3 border-b border-[#1E2738] space-y-2.5">
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search
                    className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter snippets..."
                    aria-label="Filter snippets"
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-[#10151E] border border-[#1E2738] focus:border-emerald-500/60 focus:outline-none rounded text-slate-200 placeholder:text-slate-600"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => {
                    void loadSnippets();
                    if (user) void loadMyVault(user.uid);
                  }}
                  title="Refresh stream"
                  aria-label="Refresh stream"
                  className="p-1.5 bg-[#10151E] hover:bg-[#161D2B] border border-[#1E2738] rounded text-slate-400 hover:text-slate-200 transition-colors shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setForkDraft(null);
                    setComposeError(null);
                    setView('compose');
                  }}
                  title="New snippet (n)"
                  aria-label="New snippet"
                  className="p-1.5 bg-emerald-600 hover:bg-emerald-500 rounded text-slate-950 transition-colors shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              {/* Segmented Filter Tabs */}
              <div className="flex items-center gap-1 p-0.5 bg-[#10151E] border border-[#1E2738] rounded text-[11px]">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'public', label: 'Public' },
                    { id: 'cli', label: 'CLI' },
                    { id: 'mine', label: 'Mine' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      if (tab.id === 'mine' && !user) {
                        void handleSignIn();
                        return;
                      }
                      setFilter(tab.id);
                      if (view === 'vault' && tab.id !== 'mine') setView('stream');
                    }}
                    className={`flex-1 py-1 px-2 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      (view === 'vault' ? 'mine' : filter) === tab.id
                        ? 'bg-[#161D2B] text-emerald-400 font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Snippet List */}
            <div className="flex-1 overflow-y-auto divide-y divide-[#1E2738]/70">
              {loading && filteredSnippets.length === 0 ? (
                <div className="p-4 space-y-3">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div key={idx} className="space-y-1.5">
                      <div className="h-3.5 w-3/4 bg-[#161D2B] rounded animate-pulse" />
                      <div className="h-3 w-1/2 bg-[#10151E] rounded animate-pulse" />
                    </div>
                  ))}
                </div>
              ) : filteredSnippets.length === 0 ? (
                <div className="p-5 text-xs text-slate-400 space-y-3">
                  <p>No snippets match this filter.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setFilter('all');
                      setView('compose');
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-[#161D2B] hover:bg-[#1E2738] text-slate-200 border border-[#1E2738] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Create Snippet
                  </button>
                </div>
              ) : (
                filteredSnippets.map((item) => {
                  const isActive = item.slug === selectedSlug && (view === 'stream' || view === 'vault');
                  return (
                    <button
                      key={item.slug}
                      type="button"
                      onClick={() => handleSelectSnippet(item)}
                      className={`w-full text-left px-4 py-3 transition-colors cursor-pointer block ${
                        isActive ? 'bg-[#161D2B]' : 'hover:bg-[#10151E]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-xs font-medium truncate ${
                            isActive ? 'text-emerald-400' : 'text-slate-200'
                          }`}
                        >
                          {item.title}
                        </span>
                        <span className="text-[11px] text-slate-500 font-mono shrink-0">
                          {item.slug}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400 tabular-nums truncate">
                        <span>{item.language}</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.lineCount} ln</span>
                        <span aria-hidden="true">·</span>
                        <span>{item.source === 'cli' ? 'cli' : item.visibility}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>
        )}

        {/* Right Main Viewport */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0">
          {/* Mobile & Collapse Toggle Bar */}
          <div className="flex items-center justify-between px-4 py-1.5 border-b border-[#1E2738] bg-[#0D1119] text-xs">
            <button
              type="button"
              onClick={() => setSidebarOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {sidebarOpen ? (
                <PanelLeftClose className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <PanelLeftOpen className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{sidebarOpen ? 'Hide Stream' : 'Show Stream'}</span>
            </button>

            <div className="flex md:hidden items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => setView('stream')}
                className={view === 'stream' ? 'text-emerald-400' : 'text-slate-400'}
              >
                Stream
              </button>
              <button
                type="button"
                onClick={() => setView('compose')}
                className={view === 'compose' ? 'text-emerald-400' : 'text-slate-400'}
              >
                Compose
              </button>
              <button
                type="button"
                onClick={() => setView('cli')}
                className={view === 'cli' ? 'text-emerald-400' : 'text-slate-400'}
              >
                CLI
              </button>
              <button
                type="button"
                onClick={() => setView('inspect')}
                className={view === 'inspect' ? 'text-emerald-400' : 'text-slate-400'}
              >
                Inspect
              </button>
            </div>
          </div>

          {view === 'compose' ? (
            <SnippetComposer
              key={forkDraft ? forkDraft.title : 'fresh'}
              isSignedIn={Boolean(user)}
              initialTitle={forkDraft?.title}
              initialContent={forkDraft?.content}
              initialLanguage={forkDraft?.language}
              submitting={submitting}
              error={composeError}
              onSubmit={handleCreateSnippet}
              onCancel={() => setView('stream')}
              onRequestSignIn={handleSignIn}
            />
          ) : view === 'cli' ? (
            <CliGuide
              onComposeNew={() => {
                setForkDraft(null);
                setComposeError(null);
                setView('compose');
              }}
            />
          ) : view === 'inspect' ? (
            <PublicInspector
              initialTarget={inspectTarget}
              onShareReport={(title, content) => {
                setForkDraft({ title, content, language: 'json' });
                setComposeError(null);
                setView('compose');
              }}
            />
          ) : (
            <SnippetViewer
              snippet={activeSnippet}
              loading={loading && !activeSnippet}
              canDelete={canDeleteActive}
              wrap={wrap}
              onToggleWrap={() => setWrap((prev) => !prev)}
              onCopyContent={() => void handleCopyText()}
              onCopyUrl={() => void handleCopyUrl()}
              onCopyCurl={() => void handleCopyCurl()}
              onFork={handleFork}
              onDelete={(s) => void handleDeleteSnippet(s)}
              onComposeNew={() => {
                setForkDraft(null);
                setComposeError(null);
                setView('compose');
              }}
              onOpenCliGuide={() => setView('cli')}
            />
          )}
        </main>
      </div>
    </div>
  );
}
