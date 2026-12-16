// Why: the admin project viewer (HOD / Super Admin read a submitted project in the
// app instead of downloading and unzipping it). Pure helpers: the folder tree, which
// file to open first, and a small syntax highlighter. The highlighter returns tokens
// that are rendered as React text, never as HTML, so candidate code cannot inject
// markup.

import type { ProjectFileEntryDto } from '@exam/shared';

// ---- tree ---------------------------------------------------------------------------

export interface TreeFolder {
  kind: 'folder';
  name: string;
  path: string;
  children: TreeNode[];
}
export interface TreeFile {
  kind: 'file';
  name: string;
  path: string;
  size: number;
}
export type TreeNode = TreeFolder | TreeFile;

const byName = (a: TreeNode, b: TreeNode) =>
  a.kind !== b.kind ? (a.kind === 'folder' ? -1 : 1) : a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });

/** Folders first, then files, each alphabetical (case-insensitive, numbers in order). */
export function buildTree(files: ProjectFileEntryDto[]): TreeNode[] {
  const root: TreeFolder = { kind: 'folder', name: '', path: '', children: [] };
  for (const f of files) {
    const parts = f.path.split('/').filter(Boolean);
    let dir = root;
    parts.forEach((name, i) => {
      const path = parts.slice(0, i + 1).join('/');
      if (i === parts.length - 1) {
        dir.children.push({ kind: 'file', name, path, size: f.size });
        return;
      }
      let next = dir.children.find((c): c is TreeFolder => c.kind === 'folder' && c.name === name);
      if (!next) {
        next = { kind: 'folder', name, path, children: [] };
        dir.children.push(next);
      }
      dir = next;
    });
  }
  const sort = (nodes: TreeNode[]) => {
    nodes.sort(byName);
    for (const n of nodes) if (n.kind === 'folder') sort(n.children);
  };
  sort(root.children);
  return root.children;
}

/** Folders open at first: the top two levels, so a single wrapper folder never hides the project. */
export function initialOpenFolders(tree: TreeNode[], depth = 2): Set<string> {
  const open = new Set<string>();
  const walk = (nodes: TreeNode[], level: number) => {
    if (level >= depth) return;
    for (const n of nodes) {
      if (n.kind !== 'folder') continue;
      open.add(n.path);
      walk(n.children, level + 1);
    }
  };
  walk(tree, 0);
  return open;
}

/** Every folder above a path, e.g. a/b/c.txt → a, a/b. */
export function ancestorsOf(path: string): string[] {
  const parts = path.split('/');
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'));
}

/** The file to show first: the shallowest README, else the first file. */
export function defaultFile(files: ProjectFileEntryDto[]): string | null {
  const readmes = files
    .filter((f) => /^readme(\.(md|markdown|txt|rst))?$/i.test(f.path.split('/').pop() ?? ''))
    .sort((a, b) => a.path.split('/').length - b.path.split('/').length);
  return readmes[0]?.path ?? files[0]?.path ?? null;
}

// ---- highlighting -----------------------------------------------------------------

export type TokenKind = 'plain' | 'comment' | 'string' | 'number' | 'keyword';
export interface Token {
  kind: TokenKind;
  text: string;
}

interface Lang {
  line: string[];
  block: [string, string][];
  quotes: string[];
  /** Python-style ''' and """ strings. */
  triple: boolean;
  keywords: Set<string>;
}

const words = (s: string) => new Set(s.split(/\s+/).filter(Boolean));
const C_KEYWORDS = words(`
  abstract as async await break case catch class const continue default def defer delete do else enum export extends
  false final finally fn for from func function go if impl implements import in instanceof interface internal let match
  mod module mut namespace new nil null object override package private protected pub public readonly return self static
  struct super switch this throw throws true try type typeof undefined union unsafe use val var void when where while with yield
  int long short byte char float double boolean bool string str usize i32 i64 u8 u32 u64 f32 f64
`);
const PY_KEYWORDS = words(`
  and as assert async await break class continue def del elif else except False finally for from global if import in is
  lambda None nonlocal not or pass raise return self True try while with yield print
`);
const SH_KEYWORDS = words('if then else elif fi for while do done case esac in function return export local echo exit true false');
const SQL_KEYWORDS = words(`
  select from where insert into values update set delete create table index primary key foreign references join left right
  inner outer on group by order having limit offset as and or not null is distinct count sum avg min max alter drop view
  begin commit rollback union all case when then else end default unique constraint
  SELECT FROM WHERE INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE INDEX PRIMARY KEY FOREIGN REFERENCES JOIN LEFT RIGHT
  INNER OUTER ON GROUP BY ORDER HAVING LIMIT OFFSET AS AND OR NOT NULL IS DISTINCT COUNT SUM AVG MIN MAX ALTER DROP VIEW
  BEGIN COMMIT ROLLBACK UNION ALL CASE WHEN THEN ELSE END DEFAULT UNIQUE CONSTRAINT
`);
const NONE = new Set<string>();

const C_LIKE: Lang = { line: ['//'], block: [['/*', '*/']], quotes: ['"', "'", '`'], triple: false, keywords: C_KEYWORDS };
const LANGS: Record<string, Lang> = {
  c: C_LIKE,
  python: { line: ['#'], block: [], quotes: ['"', "'"], triple: true, keywords: PY_KEYWORDS },
  hash: { line: ['#'], block: [], quotes: ['"', "'"], triple: false, keywords: SH_KEYWORDS },
  sql: { line: ['--'], block: [['/*', '*/']], quotes: ["'", '"'], triple: false, keywords: SQL_KEYWORDS },
  css: { line: [], block: [['/*', '*/']], quotes: ['"', "'"], triple: false, keywords: NONE },
  markup: { line: [], block: [['<!--', '-->']], quotes: ['"', "'"], triple: false, keywords: NONE },
  json: { line: [], block: [], quotes: ['"'], triple: false, keywords: words('true false null') },
};

const EXT_LANG: Record<string, keyof typeof LANGS> = {
  js: 'c', jsx: 'c', mjs: 'c', cjs: 'c', ts: 'c', tsx: 'c', java: 'c', kt: 'c', kts: 'c', scala: 'c', groovy: 'c', gradle: 'c',
  c: 'c', h: 'c', cc: 'c', cpp: 'c', hpp: 'c', cs: 'c', go: 'c', rs: 'c', swift: 'c', dart: 'c', php: 'c', proto: 'c',
  py: 'python', pyi: 'python',
  sh: 'hash', bash: 'hash', zsh: 'hash', rb: 'hash', r: 'hash', pl: 'hash', yml: 'hash', yaml: 'hash', toml: 'hash',
  ini: 'hash', cfg: 'hash', conf: 'hash', env: 'hash', properties: 'hash', dockerfile: 'hash', makefile: 'hash', gitignore: 'hash',
  sql: 'sql',
  css: 'css', scss: 'c', less: 'c',
  html: 'markup', htm: 'markup', xml: 'markup', svg: 'markup', vue: 'markup', svelte: 'markup',
  json: 'json', jsonc: 'c', ipynb: 'json',
};

/** The highlighting rules for a path, or null for plain text (markdown, txt, unknown). */
export function languageOf(path: string): Lang | null {
  const base = (path.split('/').pop() ?? '').toLowerCase();
  const ext = base.includes('.') ? base.slice(base.lastIndexOf('.') + 1) : base;
  const lang = EXT_LANG[ext] ?? (base.startsWith('.env') ? 'hash' : undefined);
  return lang ? LANGS[lang]! : null;
}

/** Above this the file is shown plain: highlighting huge files is not worth the wait. */
export const HIGHLIGHT_MAX_CHARS = 200_000;

const NUMBER = /0[xX][0-9a-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const IDENT = /[A-Za-z_$][\w$]*/y;

function stickyAt(re: RegExp, text: string, i: number): string | null {
  re.lastIndex = i;
  return re.exec(text)?.[0] ?? null;
}

/** Tokens for a whole file. Concatenating every token's text gives back the input. */
export function tokenize(text: string, lang: Lang | null): Token[] {
  if (!lang || text.length > HIGHLIGHT_MAX_CHARS) return [{ kind: 'plain', text }];
  const out: Token[] = [];
  const push = (kind: TokenKind, t: string) => {
    if (t === '') return;
    const last = out[out.length - 1];
    if (last && last.kind === kind && kind === 'plain') last.text += t;
    else out.push({ kind, text: t });
  };
  let i = 0;
  while (i < text.length) {
    const block = lang.block.find(([open]) => text.startsWith(open, i));
    if (block) {
      const end = text.indexOf(block[1], i + block[0].length);
      const stop = end === -1 ? text.length : end + block[1].length;
      push('comment', text.slice(i, stop));
      i = stop;
      continue;
    }
    if (lang.line.some((l) => text.startsWith(l, i))) {
      const end = text.indexOf('\n', i);
      const stop = end === -1 ? text.length : end;
      push('comment', text.slice(i, stop));
      i = stop;
      continue;
    }
    const ch = text[i]!;
    if (lang.quotes.includes(ch)) {
      const triple = lang.triple && text.startsWith(ch.repeat(3), i);
      const close = triple ? ch.repeat(3) : ch;
      const multiline = triple || ch === '`';
      let j = i + close.length;
      while (j < text.length) {
        if (text[j] === '\\') {
          j += 2;
          continue;
        }
        if (text.startsWith(close, j)) {
          j += close.length;
          break;
        }
        if (!multiline && text[j] === '\n') break;
        j++;
      }
      push('string', text.slice(i, Math.min(j, text.length)));
      i = Math.min(j, text.length);
      continue;
    }
    const prev = i > 0 ? text[i - 1]! : '';
    if (/\d/.test(ch) && !/[\w$]/.test(prev)) {
      const n = stickyAt(NUMBER, text, i)!;
      push('number', n);
      i += n.length;
      continue;
    }
    const ident = stickyAt(IDENT, text, i);
    if (ident) {
      push(lang.keywords.has(ident) ? 'keyword' : 'plain', ident);
      i += ident.length;
      continue;
    }
    push('plain', ch);
    i++;
  }
  return out;
}

/** Source files are often under 1 KB, so bytes are shown as bytes. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(/\.0$/, '')} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`;
}

/**
 * Tokens regrouped per line (a token spanning lines is split), for line numbers. The
 * newline that ends the last line does not start another one, as in editors' counts.
 */
export function toLines(tokens: Token[]): Token[][] {
  const lines: Token[][] = [[]];
  for (const t of tokens) {
    t.text.split('\n').forEach((part, k) => {
      if (k > 0) lines.push([]);
      if (part !== '') lines[lines.length - 1]!.push({ kind: t.kind, text: part });
    });
  }
  if (lines.length > 1 && lines[lines.length - 1]!.length === 0) lines.pop();
  return lines;
}
