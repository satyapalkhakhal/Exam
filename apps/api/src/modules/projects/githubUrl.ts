// modules/projects/githubUrl.ts
// A candidate's GitHub repository link: https://github.com/<owner>/<repo>
// (optionally with .git or a path), at most 300 characters. No network check:
// private repositories are legitimate and the API does not call out.

export const GITHUB_URL_MAX = 300;
const PATTERN = /^https:\/\/github\.com\/[A-Za-z0-9-]+\/[A-Za-z0-9._-]+(\/[^\s]*)?$/;

export function parseGithubUrl(raw: string): string | null {
  const url = raw.trim().replace(/\/+$/, '');
  if (url.length === 0 || url.length > GITHUB_URL_MAX) return null;
  return PATTERN.test(url) ? url : null;
}
