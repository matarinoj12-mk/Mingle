import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  PUBLIC_DIRECTORY,
  inspectPublicTarget,
  validatePublicTarget,
} from './src/server/publicInspector.ts';

const PORT = 3000;
const MAX_CONTENT_BYTES = 200_000;
const MAX_STORED_PASTES = 500;
const SLUG_REGEX = /^[a-zA-Z0-9_-]{3,32}$/;

const ALLOWED_LANGUAGES = new Set([
  'plaintext',
  'typescript',
  'javascript',
  'python',
  'rust',
  'go',
  'bash',
  'json',
  'sql',
  'yaml',
  'markdown',
  'css',
  'html',
  'diff',
]);

interface CliPasteRecord {
  slug: string;
  title: string;
  content: string;
  language: string;
  visibility: 'public' | 'unlisted';
  burnAfterRead: boolean;
  lineCount: number;
  byteSize: number;
  createdAt: string;
  expiresAt: string | null;
  deleteTokenHash: string;
  source: 'cli';
}

interface PublicPastePayload {
  slug: string;
  title: string;
  content: string;
  language: string;
  visibility: 'public' | 'unlisted';
  burnAfterRead: boolean;
  lineCount: number;
  byteSize: number;
  createdAt: string;
  expiresAt: string | null;
  source: 'cli' | 'firestore';
  ownerHandle: string;
}

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

const DATA_FILE = path.resolve(process.cwd(), '.ttybin-pastes.json');
const CONFIG_FILE = path.resolve(process.cwd(), 'firebase-applet-config.json');

function loadFirebaseConfig(): FirebaseAppletConfig | null {
  try {
    if (!fs.existsSync(CONFIG_FILE)) return null;
    const raw = fs.readFileSync(CONFIG_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<FirebaseAppletConfig>;
    if (parsed.projectId && parsed.apiKey && parsed.firestoreDatabaseId) {
      return {
        projectId: String(parsed.projectId),
        apiKey: String(parsed.apiKey),
        firestoreDatabaseId: String(parsed.firestoreDatabaseId),
      };
    }
    return null;
  } catch {
    return null;
  }
}

const firebaseConfig = loadFirebaseConfig();

const pasteStore = new Map<string, CliPasteRecord>();

function loadPastesFromDisk() {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    const now = Date.now();
    for (const item of parsed) {
      if (
        item &&
        typeof item.slug === 'string' &&
        SLUG_REGEX.test(item.slug) &&
        typeof item.content === 'string' &&
        typeof item.title === 'string'
      ) {
        if (item.expiresAt && new Date(item.expiresAt).getTime() <= now) continue;
        pasteStore.set(item.slug, item as CliPasteRecord);
      }
    }
  } catch {
    // Ignore corrupted cache file on boot
  }
}

function persistPastesToDisk() {
  try {
    const entries = Array.from(pasteStore.values()).slice(-MAX_STORED_PASTES);
    fs.writeFileSync(DATA_FILE, JSON.stringify(entries), 'utf8');
  } catch {
    // Non-fatal if filesystem is read-only
  }
}

function pruneExpiredPastes() {
  const now = Date.now();
  let changed = false;
  for (const [slug, paste] of pasteStore.entries()) {
    if (paste.expiresAt && new Date(paste.expiresAt).getTime() <= now) {
      pasteStore.delete(slug);
      changed = true;
    }
  }
  if (pasteStore.size > MAX_STORED_PASTES) {
    const sorted = Array.from(pasteStore.values()).sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
    const excess = sorted.length - MAX_STORED_PASTES;
    for (let i = 0; i < excess; i++) {
      pasteStore.delete(sorted[i].slug);
      changed = true;
    }
  }
  if (changed) persistPastesToDisk();
}

function generateSlug(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  let slug = '';
  for (let i = 0; i < 6; i++) {
    slug += alphabet[crypto.randomInt(0, alphabet.length)];
  }
  return pasteStore.has(slug) ? `${slug}${crypto.randomInt(10, 99)}` : slug;
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function detectLanguage(content: string, title?: string): string {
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
  if (trimmed.startsWith('#!/bin/bash') || trimmed.startsWith('#!/usr/bin/env bash') || trimmed.startsWith('#!/bin/sh')) {
    return 'bash';
  }
  if (trimmed.startsWith('#!/usr/bin/env python') || /\bdef\s+\w+\(.*\):/.test(trimmed)) return 'python';
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch {
      // Not strict JSON
    }
  }
  if (/\b(interface|type)\s+\w+\s*[={]/.test(trimmed) || /:\s*(string|number|boolean)\b/.test(trimmed)) {
    return 'typescript';
  }
  if (/\bfn\s+\w+\s*\(/.test(trimmed) && /\blet\s+mut\b/.test(trimmed)) return 'rust';
  if (/\bfunc\s+\w+\s*\(/.test(trimmed) && /\bpackage\s+\w+/.test(trimmed)) return 'go';
  if (/^(SELECT|INSERT|UPDATE|DELETE|CREATE TABLE|WITH)\b/i.test(trimmed)) return 'sql';
  if (/^(diff --git|---\s|@@\s)/m.test(trimmed)) return 'diff';
  return 'plaintext';
}

function isTerminalUserAgent(req: Request): boolean {
  const ua = (req.get('user-agent') || '').toLowerCase();
  return ua.includes('curl/') || ua.includes('wget/') || ua.includes('httpie/') || ua.includes('lwp-');
}

function getBaseUrl(req: Request): string {
  const envUrl = process.env.APP_URL;
  if (envUrl && /^https?:\/\//i.test(envUrl) && !envUrl.includes('MY_APP_URL')) {
    return envUrl.replace(/\/+$/, '');
  }
  const host = req.get('host') || `localhost:${PORT}`;
  const proto = req.protocol === 'https' || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
  return `${proto}://${host}`;
}

function toPublicPayload(record: CliPasteRecord): PublicPastePayload {
  return {
    slug: record.slug,
    title: record.title,
    content: record.content,
    language: record.language,
    visibility: record.visibility,
    burnAfterRead: record.burnAfterRead,
    lineCount: record.lineCount,
    byteSize: record.byteSize,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    source: 'cli',
    ownerHandle: 'cli-stdin',
  };
}

function extractFirestoreString(field: Record<string, unknown> | undefined): string {
  if (!field) return '';
  if (typeof field.stringValue === 'string') return field.stringValue;
  return '';
}

function extractFirestoreInt(field: Record<string, unknown> | undefined): number {
  if (!field) return 0;
  if (typeof field.integerValue === 'string' || typeof field.integerValue === 'number') {
    return Number(field.integerValue) || 0;
  }
  return 0;
}

async function fetchPublicFirestoreSnippet(slug: string): Promise<PublicPastePayload | null> {
  if (!firebaseConfig || !SLUG_REGEX.test(slug)) return null;
  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId,
  )}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/snippets/${encodeURIComponent(
    slug,
  )}?key=${encodeURIComponent(firebaseConfig.apiKey)}`;

  try {
    const res = await fetch(endpoint, { method: 'GET' });
    if (!res.ok) return null;
    const doc = (await res.json()) as { fields?: Record<string, Record<string, unknown>> };
    if (!doc.fields) return null;
    const visibility = extractFirestoreString(doc.fields.visibility);
    if (visibility !== 'public' && visibility !== 'unlisted') return null;

    const content = extractFirestoreString(doc.fields.content);
    const title = extractFirestoreString(doc.fields.title) || slug;
    const language = extractFirestoreString(doc.fields.language) || 'plaintext';
    const ownerHandle = extractFirestoreString(doc.fields.ownerHandle) || 'vault';
    const createdAt =
      (doc.fields.createdAt?.timestampValue as string | undefined) || new Date().toISOString();

    return {
      slug,
      title,
      content,
      language: ALLOWED_LANGUAGES.has(language) ? language : 'plaintext',
      visibility,
      burnAfterRead: false,
      lineCount: extractFirestoreInt(doc.fields.lineCount) || content.split(/\r?\n/).length,
      byteSize: extractFirestoreInt(doc.fields.byteSize) || Buffer.byteLength(content, 'utf8'),
      createdAt,
      expiresAt: null,
      source: 'firestore',
      ownerHandle,
    };
  } catch {
    return null;
  }
}

function seedInitialExamplesIfEmpty() {
  if (pasteStore.size > 0) return;
  const now = new Date().toISOString();
  const samples: Array<{
    slug: string;
    title: string;
    language: string;
    content: string;
  }> = [
    {
      slug: 'welcome',
      title: 'ttybin-quickstart.sh',
      language: 'bash',
      content: [
        '#!/usr/bin/env bash',
        '# Share any file or command output directly from your terminal:',
        '',
        'echo "hello from ttybin" | curl -s --data-binary @- <URL>/api/paste',
        '',
        '# Upload a local source file:',
        'curl -s --data-binary @main.ts "<URL>/api/paste?title=main.ts"',
        '',
        '# Fetch raw snippet back to stdout:',
        'curl -s <URL>/raw/welcome',
      ].join('\n'),
    },
    {
      slug: 'rate-limit',
      title: 'token-bucket.ts',
      language: 'typescript',
      content: [
        'export class TokenBucket {',
        '  private tokens: number;',
        '  private lastRefill: number;',
        '',
        '  constructor(',
        '    private readonly capacity: number,',
        '    private readonly refillPerSec: number,',
        '  ) {',
        '    this.tokens = capacity;',
        '    this.lastRefill = Date.now();',
        '  }',
        '',
        '  consume(cost = 1): boolean {',
        '    const now = Date.now();',
        '    const elapsed = (now - this.lastRefill) / 1000;',
        '    this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillPerSec);',
        '    this.lastRefill = now;',
        '    if (this.tokens < cost) return false;',
        '    this.tokens -= cost;',
        '    return true;',
        '  }',
        '}',
      ].join('\n'),
    },
    {
      slug: 'pg-vacuum',
      title: 'table-bloat-check.sql',
      language: 'sql',
      content: [
        'SELECT',
        '  schemaname,',
        '  relname AS table_name,',
        '  n_live_tup,',
        '  n_dead_tup,',
        '  round(100.0 * n_dead_tup / nullif(n_live_tup + n_dead_tup, 0), 2) AS dead_pct',
        'FROM pg_stat_user_tables',
        'WHERE n_dead_tup > 1000',
        'ORDER BY n_dead_tup DESC',
        'LIMIT 20;',
      ].join('\n'),
    },
  ];

  for (const s of samples) {
    pasteStore.set(s.slug, {
      slug: s.slug,
      title: s.title,
      content: s.content,
      language: s.language,
      visibility: 'public',
      burnAfterRead: false,
      lineCount: s.content.split(/\r?\n/).length,
      byteSize: Buffer.byteLength(s.content, 'utf8'),
      createdAt: now,
      expiresAt: null,
      deleteTokenHash: hashToken(crypto.randomBytes(24).toString('hex')),
      source: 'cli',
    });
  }
  persistPastesToDisk();
}

async function startServer() {
  loadPastesFromDisk();
  seedInitialExamplesIfEmpty();

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });

  const createRateLimiter = (maxHits: number, windowMs: number) => {
    const buckets = new Map<string, { count: number; resetAt: number }>();
    return (req: Request, res: Response, next: NextFunction) => {
      const key = req.ip || 'unknown';
      const now = Date.now();
      const entry = buckets.get(key);
      if (!entry || entry.resetAt <= now) {
        if (buckets.size > 2000) buckets.clear();
        buckets.set(key, { count: 1, resetAt: now + windowMs });
        next();
        return;
      }
      if (entry.count >= maxHits) {
        const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
        res.setHeader('Retry-After', String(retrySec));
        res.status(429).json({ error: `Rate limit exceeded. Retry in ${retrySec}s.` });
        return;
      }
      entry.count += 1;
      next();
    };
  };

  const pasteLimiter = createRateLimiter(20, 5 * 60_000);
  const inspectLimiter = createRateLimiter(25, 5 * 60_000);
  const readLimiter = createRateLimiter(120, 60_000);

  const sanitizeTerminalOutput = (input: string): string =>
    input
      .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
      .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');

  const sanitizeTitle = (input: string): string =>
    input.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 120);

  app.use(express.text({ type: ['text/*', 'application/octet-stream'], limit: '250kb' }));
  app.use(
    express.urlencoded({
      extended: false,
      limit: '250kb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    }),
  );
  app.use(express.json({ limit: '250kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  app.get('/api/directory', (_req: Request, res: Response) => {
    res.json({ entries: PUBLIC_DIRECTORY });
  });

  app.get('/api/inspect', inspectLimiter, async (req: Request, res: Response) => {
    const rawTarget = typeof req.query.target === 'string' ? req.query.target : '';
    const check = validatePublicTarget(rawTarget);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const result = await inspectPublicTarget(check.target, check.kind);
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  });

  app.get('/cli', (req: Request, res: Response) => {
    const baseUrl = getBaseUrl(req);
    const script = [
      '# ttybin shell helper — add to ~/.zshrc or ~/.bashrc',
      'ttybin() {',
      '  local title="${1:-stdin.txt}"',
      `  local endpoint="${baseUrl}/api/paste"`,
      '  if [ -t 0 ] && [ -n "${1:-}" ] && [ -f "$1" ]; then',
      '    curl -sS --data-binary @"$1" "${endpoint}?title=$(basename "$1")"',
      '  elif [ ! -t 0 ]; then',
      '    curl -sS --data-binary @- "${endpoint}?title=${title}"',
      '  else',
      '    echo "Usage: echo hello | ttybin [title]  OR  ttybin path/to/file"',
      '    return 1',
      '  fi',
      '}',
      '',
    ].join('\n');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(script);
  });

  app.get('/api/pastes', (_req: Request, res: Response) => {
    pruneExpiredPastes();
    const list = Array.from(pasteStore.values())
      .filter((p) => p.visibility === 'public')
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 50)
      .map(toPublicPayload);
    res.json({ pastes: list });
  });

  app.get('/api/pastes/:slug', readLimiter, async (req: Request, res: Response) => {
    pruneExpiredPastes();
    const slug = String(req.params.slug || '');
    if (!SLUG_REGEX.test(slug)) {
      res.status(400).json({ error: 'Invalid snippet slug.' });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    const record = pasteStore.get(slug);
    if (record) {
      const payload = toPublicPayload(record);
      if (record.burnAfterRead && req.query.peek !== '1') {
        pasteStore.delete(slug);
        persistPastesToDisk();
      }
      res.json({ paste: payload });
      return;
    }

    const firestoreSnippet = await fetchPublicFirestoreSnippet(slug);
    if (firestoreSnippet) {
      res.json({ paste: firestoreSnippet });
      return;
    }

    res.status(404).json({ error: 'Snippet not found or expired.' });
  });

  const handleCreatePaste = (req: Request, res: Response) => {
    pruneExpiredPastes();

    let rawContent = '';
    let rawTitle = typeof req.query.title === 'string' ? req.query.title : '';
    let rawLang = typeof req.query.lang === 'string' ? req.query.lang : '';
    let rawVisibility = typeof req.query.visibility === 'string' ? req.query.visibility : 'public';
    let burnAfterRead = req.query.burn === '1' || req.query.burn === 'true';
    let ttlHours: number | null = null;

    if (typeof req.body === 'string') {
      rawContent = req.body;
    } else if (req.body && typeof req.body === 'object') {
      const body = req.body as Record<string, unknown>;
      if (typeof body.content === 'string') rawContent = body.content;
      else if (typeof body.text === 'string') rawContent = body.text;
      else if (typeof body.f === 'string') rawContent = body.f;
      if (typeof body.title === 'string') rawTitle = body.title;
      if (typeof body.language === 'string') rawLang = body.language;
      if (typeof body.visibility === 'string') rawVisibility = body.visibility;
      if (body.burnAfterRead === true) burnAfterRead = true;
      if (typeof body.ttlHours === 'number' && Number.isFinite(body.ttlHours) && body.ttlHours > 0) {
        ttlHours = Math.min(body.ttlHours, 24 * 30);
      }
      if (!rawContent) {
        const rawFallback = (req as Request & { rawBody?: string }).rawBody;
        if (typeof rawFallback === 'string' && rawFallback.length > 0) {
          rawContent = rawFallback;
        }
      }
    }

    if (!rawContent || rawContent.trim().length === 0) {
      res.status(400).json({ error: 'Snippet content cannot be empty.' });
      return;
    }

    const byteSize = Buffer.byteLength(rawContent, 'utf8');
    if (byteSize > MAX_CONTENT_BYTES) {
      res.status(413).json({ error: `Snippet exceeds ${MAX_CONTENT_BYTES} byte limit.` });
      return;
    }

    const slug = generateSlug();
    const cleanTitle = sanitizeTitle(rawTitle) || `paste-${slug}.txt`;
    const detected = rawLang && ALLOWED_LANGUAGES.has(rawLang.toLowerCase())
      ? rawLang.toLowerCase()
      : detectLanguage(rawContent, cleanTitle);
    const visibility = rawVisibility === 'unlisted' ? 'unlisted' : 'public';
    const createdAt = new Date().toISOString();
    const expiresAt = ttlHours ? new Date(Date.now() + ttlHours * 3600_000).toISOString() : null;
    const deleteToken = crypto.randomBytes(18).toString('hex');

    const record: CliPasteRecord = {
      slug,
      title: cleanTitle,
      content: rawContent,
      language: detected,
      visibility,
      burnAfterRead,
      lineCount: rawContent.split(/\r?\n/).length,
      byteSize,
      createdAt,
      expiresAt,
      deleteTokenHash: hashToken(deleteToken),
      source: 'cli',
    };

    pasteStore.set(slug, record);
    persistPastesToDisk();

    const baseUrl = getBaseUrl(req);
    const shareUrl = `${baseUrl}/p/${slug}`;
    const rawUrl = `${baseUrl}/raw/${slug}`;

    if (isTerminalUserAgent(req) || req.query.format === 'text') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(201).send(`${shareUrl}\n`);
      return;
    }

    res.status(201).json({
      paste: toPublicPayload(record),
      url: shareUrl,
      rawUrl,
      deleteToken,
    });
  };

  app.post('/api/paste', pasteLimiter, handleCreatePaste);
  app.post('/paste', pasteLimiter, handleCreatePaste);

  app.delete('/api/pastes/:slug', (req: Request, res: Response) => {
    const slug = String(req.params.slug || '');
    if (!SLUG_REGEX.test(slug)) {
      res.status(400).json({ error: 'Invalid snippet slug.' });
      return;
    }
    const record = pasteStore.get(slug);
    if (!record) {
      res.status(404).json({ error: 'Snippet not found.' });
      return;
    }
    const token = String(req.get('x-delete-token') || '');
    if (!token) {
      res.status(401).json({ error: 'Missing delete token.' });
      return;
    }
    const incomingHash = hashToken(token);
    const expectedBuf = Buffer.from(record.deleteTokenHash, 'hex');
    const incomingBuf = Buffer.from(incomingHash, 'hex');
    if (expectedBuf.length !== incomingBuf.length || !crypto.timingSafeEqual(expectedBuf, incomingBuf)) {
      res.status(403).json({ error: 'Invalid delete token.' });
      return;
    }
    pasteStore.delete(slug);
    persistPastesToDisk();
    res.json({ deleted: true, slug });
  });

  app.get('/raw/:slug', readLimiter, async (req: Request, res: Response) => {
    pruneExpiredPastes();
    const slug = String(req.params.slug || '');
    if (!SLUG_REGEX.test(slug)) {
      res.status(400).type('text/plain').send('Invalid slug.\n');
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    const record = pasteStore.get(slug);
    if (record) {
      const safeContent = sanitizeTerminalOutput(record.content);
      if (record.burnAfterRead) {
        pasteStore.delete(slug);
        persistPastesToDisk();
      }
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(safeContent.endsWith('\n') ? safeContent : `${safeContent}\n`);
      return;
    }

    const firestoreSnippet = await fetchPublicFirestoreSnippet(slug);
    if (firestoreSnippet) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const safeContent = sanitizeTerminalOutput(firestoreSnippet.content);
      res.send(safeContent.endsWith('\n') ? safeContent : `${safeContent}\n`);
      return;
    }

    res.status(404).type('text/plain').send('Snippet not found or expired.\n');
  });

  app.get('/p/:slug', readLimiter, async (req: Request, res: Response, next: NextFunction) => {
    if (!isTerminalUserAgent(req) && req.query.raw !== '1') {
      next();
      return;
    }
    pruneExpiredPastes();
    const slug = String(req.params.slug || '');
    if (!SLUG_REGEX.test(slug)) {
      res.status(400).type('text/plain').send('Invalid slug.\n');
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    const record = pasteStore.get(slug);
    if (record) {
      const safeContent = sanitizeTerminalOutput(record.content);
      if (record.burnAfterRead) {
        pasteStore.delete(slug);
        persistPastesToDisk();
      }
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(safeContent.endsWith('\n') ? safeContent : `${safeContent}\n`);
      return;
    }

    const firestoreSnippet = await fetchPublicFirestoreSnippet(slug);
    if (firestoreSnippet) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const safeContent = sanitizeTerminalOutput(firestoreSnippet.content);
      res.send(safeContent.endsWith('\n') ? safeContent : `${safeContent}\n`);
      return;
    }

    res.status(404).type('text/plain').send('Snippet not found or expired.\n');
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ttybin server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ttybin server:', err);
  process.exit(1);
});
