// parseGithubUrl: a GitHub repository link, https only, no network check
// (private repositories are legitimate; design §7.4).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGithubUrl } from '../src/modules/projects/githubUrl.js';

test('accepts a repo link, with .git, with a path, trimmed, trailing slash dropped', () => {
  assert.equal(parseGithubUrl('https://github.com/a/b'), 'https://github.com/a/b');
  assert.equal(parseGithubUrl('https://github.com/a/b.git'), 'https://github.com/a/b.git');
  assert.equal(parseGithubUrl('https://github.com/a/b/tree/main'), 'https://github.com/a/b/tree/main');
  assert.equal(parseGithubUrl('  https://github.com/some-user/my.repo_1/  '), 'https://github.com/some-user/my.repo_1');
});

test('rejects http, no repo, another host, lookalike hosts and over-long links', () => {
  for (const bad of [
    'http://github.com/a/b',
    'https://github.com/a',
    'github.com/a/b',
    'https://gitlab.com/a/b',
    'https://github.com.evil.io/a/b',
    'https://evil.io/github.com/a/b',
    'https://github.com/a/b c',
    'javascript:alert(1)//https://github.com/a/b',
    '',
  ]) {
    assert.equal(parseGithubUrl(bad), null, bad);
  }
  const long = `https://github.com/a/${'b'.repeat(301 - 'https://github.com/a/'.length)}`;
  assert.equal(long.length, 301);
  assert.equal(parseGithubUrl(long), null);
});
