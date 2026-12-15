// Project viewer helpers: the file tree, which file opens first, and highlighting.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ancestorsOf,
  buildTree,
  defaultFile,
  formatBytes,
  HIGHLIGHT_MAX_CHARS,
  initialOpenFolders,
  languageOf,
  toLines,
  tokenize,
  type Token,
  type TreeNode,
} from '../src/lib/projectViewer.js';

const files = [
  { path: 'app/src/index.js', size: 10 },
  { path: 'app/README.md', size: 5 },
  { path: 'app/src/util/b.js', size: 1 },
  { path: 'app/Zeta.txt', size: 1 },
  { path: 'app/alpha.txt', size: 1 },
  { path: 'app/docs/readme.txt', size: 1 },
];

const names = (nodes: TreeNode[]): unknown => nodes.map((n) => (n.kind === 'folder' ? { [n.name]: names(n.children) } : n.name));

test('buildTree: folders first, then files, case-insensitive', () => {
  assert.deepEqual(names(buildTree(files)), [
    { app: [{ docs: ['readme.txt'] }, { src: [{ util: ['b.js'] }, 'index.js'] }, 'alpha.txt', 'README.md', 'Zeta.txt'] },
  ]);
});

test('initialOpenFolders opens two levels; ancestorsOf lists parent folders', () => {
  assert.deepEqual([...initialOpenFolders(buildTree(files))].sort(), ['app', 'app/docs', 'app/src']);
  assert.deepEqual(ancestorsOf('a/b/c.txt'), ['a', 'a/b']);
  assert.deepEqual(ancestorsOf('c.txt'), []);
});

test('defaultFile: the shallowest README, else the first file, else null', () => {
  assert.equal(defaultFile(files), 'app/README.md');
  assert.equal(defaultFile([{ path: 'x/main.py', size: 1 }]), 'x/main.py');
  assert.equal(defaultFile([]), null);
});

test('languageOf picks rules by extension; markdown and unknown are plain', () => {
  assert.ok(languageOf('src/a.tsx'));
  assert.ok(languageOf('main.py'));
  assert.ok(languageOf('.env.local'));
  assert.ok(languageOf('Dockerfile'));
  assert.equal(languageOf('README.md'), null);
  assert.equal(languageOf('notes'), null);
});

const kinds = (tokens: Token[]) => tokens.filter((t) => t.kind !== 'plain').map((t) => `${t.kind}:${t.text}`);

test('tokenize C-like: keywords, strings with escapes, numbers, line and block comments', () => {
  const src = 'const s = "a\\"b"; // hi\n/* x\ny */ return 42;';
  const tokens = tokenize(src, languageOf('a.js'));
  assert.equal(tokens.map((t) => t.text).join(''), src, 'tokens rebuild the source');
  assert.deepEqual(kinds(tokens), ['keyword:const', 'string:"a\\"b"', 'comment:// hi', 'comment:/* x\ny */', 'keyword:return', 'number:42']);
});

test('tokenize Python: # comments and triple-quoted strings; identifiers with digits are not numbers', () => {
  const src = 'def f(x1):\n    """doc\n    more"""\n    return x1  # done';
  assert.deepEqual(kinds(tokenize(src, languageOf('a.py'))), ['keyword:def', 'string:"""doc\n    more"""', 'keyword:return', 'comment:# done']);
});

test('tokenize: an unterminated single-line string stops at the end of the line', () => {
  const tokens = tokenize("x = 'oops\ny = 1", languageOf('a.py'));
  assert.deepEqual(kinds(tokens), ["string:'oops", 'number:1']);
});

test('tokenize: plain for no language and for huge files', () => {
  assert.deepEqual(tokenize('# Title', null), [{ kind: 'plain', text: '# Title' }]);
  const big = 'x'.repeat(HIGHLIGHT_MAX_CHARS + 1);
  assert.equal(tokenize(big, languageOf('a.js')).length, 1);
});

test('toLines splits multi-line tokens and keeps empty lines', () => {
  const lines = toLines([{ kind: 'comment', text: '/* a\nb */' }, { kind: 'plain', text: '\n\nx' }]);
  assert.deepEqual(lines, [[{ kind: 'comment', text: '/* a' }], [{ kind: 'comment', text: 'b */' }], [], [{ kind: 'plain', text: 'x' }]]);
});

test('toLines: a final newline does not add an empty last line; an empty file is one line', () => {
  assert.equal(toLines([{ kind: 'plain', text: 'a\nb\n' }]).length, 2);
  assert.equal(toLines([{ kind: 'plain', text: 'a\n\n' }]).length, 2);
  assert.equal(toLines([{ kind: 'plain', text: '' }]).length, 1);
});

test('formatBytes: bytes under 1 KB, then KB and MB with one decimal', () => {
  assert.equal(formatBytes(44), '44 B');
  assert.equal(formatBytes(1024), '1 KB');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(3 * 1024 * 1024), '3 MB');
});
