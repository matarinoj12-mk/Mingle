export type SnippetLanguage =
  | 'plaintext'
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'rust'
  | 'go'
  | 'bash'
  | 'json'
  | 'sql'
  | 'yaml'
  | 'markdown'
  | 'css'
  | 'html'
  | 'diff';

export type SnippetVisibility = 'public' | 'unlisted' | 'private';

export type PortalView = 'stream' | 'compose' | 'cli' | 'vault' | 'inspect';

export type StreamFilter = 'all' | 'public' | 'cli' | 'mine';

export interface SnippetItem {
  slug: string;
  title: string;
  content: string;
  language: SnippetLanguage;
  visibility: SnippetVisibility;
  burnAfterRead: boolean;
  lineCount: number;
  byteSize: number;
  createdAt: string;
  updatedAt?: string;
  expiresAt?: string | null;
  source: 'cli' | 'firestore';
  ownerId?: string;
  ownerHandle: string;
  deleteToken?: string;
}

export const ALLOWED_LANGUAGES: SnippetLanguage[] = [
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
];

// Synchronized verbatim with firebase-blueprint.json
export const SNIPPET_LIMITS = {
  slugMin: 3,
  slugMax: 32,
  slugPattern: /^[a-zA-Z0-9_-]+$/,
  titleMin: 1,
  titleMax: 120,
  contentMin: 1,
  contentMax: 200000,
  handleMax: 48,
} as const;
