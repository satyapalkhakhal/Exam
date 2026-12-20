// modules/ats/ats.scorer.ts
// Verbatim ATS scoring. Keywords are lifted from the JD exactly as written
// (list items under requirement headings, technical tokens, repeated terms),
// then each is looked for in the resume as the same words: case-insensitive,
// whole words, any whitespace between words, but no stemming, synonyms or
// fuzzy matching. Every hit is backed by the resume line it occurs on, quoted.
//
// score = 85% weighted keyword coverage + 15% job title found verbatim.
// Weights: REQUIRED 3, GENERAL 2, PREFERRED 1.

import type { AtsKeywordDto, AtsKeywordImportance } from '@exam/shared';

const WEIGHT: Record<AtsKeywordImportance, number> = { REQUIRED: 3, GENERAL: 2, PREFERRED: 1 };
export const MAX_KEYWORDS = 40;
const KEYWORD_SHARE = 0.85;
const TITLE_SHARE = 0.15;

// JD filler: never a keyword on its own.
const STOP = new Set(
  `a about above after again all also am an and any are as at be been being below between both but by can could did do does doing down during each few for from further had has have having he her here hers him his how i if in into is it its itself just me more most must my no nor not now of off on once only or other our ours out over own same she should so some such than that the their theirs them then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours
  ability able across activities additional apply run runs running plan plans planning track tracks tracking report reports reporting manage manages managing handle handles perform performs prepare prepares maintain maintains coordinate coordinates assist assists own owns hiring hire intern interns internship applicant applicants candidate candidates closely company job role position responsibilities responsibility requirements requirement required preferred qualification qualifications skills skill experience experienced years year work working worked team teams strong good excellent knowledge understanding familiarity familiar proficient proficiency etc including include includes various new ensure ensuring well within based using use used per like plus nice must-have opportunity opportunities looking join us we're you'll day days help helps support related relevant key level high multiple across part time full minimum min max least e.g i.e degree`.split(/\s+/),
);

const REQUIRED_HEAD = /\b(requir|must|mandatory|essential|qualification|eligibilit|what you( will)? need|who you are|key skills|technical skills|skills)\w*/i;
const PREFERRED_HEAD = /\b(prefer|nice|good to have|bonus|plus|desirable|added advantage|optional)\w*/i;
const BULLET = /^\s*(?:[-*•·▪●■◆►✓✔]|\d{1,2}[.)]|[a-z][.)])\s+/i;
// Action verbs that open a list item ("Writing unit tests", "Build REST APIs"):
// dropped from the start of a phrase only, so the skill after them is the keyword.
const LEAD_VERBS = new Set(
  `write writes writing build builds building design designs designing develop develops developing implement implements implementing create creates creating deploy deploys deploying debug debugs debugging optimize optimizes optimizing optimise optimises optimising analyze analyzes analyzing analyse analyses analysing lead leads leading collaborate collaborates collaborating communicate communicates communicating conduct conducts conducting deliver delivers delivering drive drives driving review reviews reviewing`.split(
    /\s+/,
  ),
);

const clean = (t: string): string => t.replace(/^[\s"'“”‘’(\[]+|[\s"'“”‘’)\].,;:!?]+$/g, '').replace(/\s+/g, ' ');

/** Technical-looking token: has + # . / digits inside, or is ALL CAPS, or CamelCase. */
const isTechToken = (w: string): boolean =>
  /^[A-Za-z][\w]*[+#]+$/.test(w) || // C++, C#
  /^\.?[A-Za-z][\w-]*\.[A-Za-z][\w.]*$/.test(w) || // Node.js, .NET, ASP.NET
  /^[A-Z]{2,}[A-Za-z0-9]*$/.test(w) || // SQL, AWS, CFA, GST
  /^[a-z]+[A-Z][A-Za-z]+$/.test(w) || // camelCase
  /^[A-Z][a-z]+[A-Z][A-Za-z]+$/.test(w) || // PostgreSQL, TypeScript
  /^[A-Za-z]+\d+[A-Za-z0-9]*$/.test(w); // S3, Python3, ES6

const contentWords = (t: string): string[] => t.split(/\s+/).map(clean).filter((w) => w && !STOP.has(w.toLowerCase()));

/** A short list item kept as a phrase: 1–4 words, at least one not filler. */
function asPhrase(item: string): string | null {
  const t = clean(item.replace(BULLET, ''));
  if (!t || t.length > 40) return null;
  const words = t.split(' ');
  if (words.length > 4) return null;
  if (!words.some((w) => !STOP.has(w.toLowerCase()) && /[\p{L}]/u.test(w))) return null;
  // Strip leading filler and action verbs ("Knowledge of SQL" -> "SQL";
  // "strong Excel" -> "Excel"; "Writing unit" -> "unit").
  while (words.length > 1 && (STOP.has(words[0]!.toLowerCase()) || LEAD_VERBS.has(words[0]!.toLowerCase()))) words.shift();
  while (words.length > 1 && STOP.has(words[words.length - 1]!.toLowerCase())) words.pop();
  const p = words.join(' ');
  return p.length >= 2 ? p : null;
}

interface Candidate {
  term: string;
  importance: AtsKeywordImportance;
  score: number;
}

/** Keywords from the JD, verbatim (first spelling seen wins), most important first. */
export function extractJdKeywords(jd: string, jobTitle = ''): { term: string; importance: AtsKeywordImportance }[] {
  const found = new Map<string, Candidate>();
  const titleKey = jobTitle.trim().toLowerCase();
  const rank: Record<AtsKeywordImportance, number> = { REQUIRED: 3, GENERAL: 2, PREFERRED: 1 };
  const add = (term: string, importance: AtsKeywordImportance, score: number) => {
    const key = term.toLowerCase();
    if (!key || key === titleKey || STOP.has(key) || /^\d+$/.test(key)) return;
    const prev = found.get(key);
    if (!prev) found.set(key, { term, importance, score });
    else {
      prev.score += score;
      if (rank[importance] > rank[prev.importance]) prev.importance = importance;
    }
  };

  let section: AtsKeywordImportance = 'GENERAL';
  const counts = new Map<string, { word: string; n: number }>();
  for (const rawLine of jd.replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const isHeading = !BULLET.test(line) && line.length <= 60 && (/:$/.test(line) || line.split(/\s+/).length <= 5) && !/[.!?]$/.test(line);
    if (isHeading) {
      section = PREFERRED_HEAD.test(line) ? 'PREFERRED' : REQUIRED_HEAD.test(line) ? 'REQUIRED' : 'GENERAL';
      // "Skills: Java, SQL" on one line: the part after the colon is a list.
      const after = line.split(':').slice(1).join(':');
      if (!after.trim()) continue;
    }
    const body = line.includes(':') && line.indexOf(':') < 40 ? line.slice(line.indexOf(':') + 1) : line;
    // Phrases come from lists: bullets, requirement / good-to-have sections, or "Skills: a, b" lines.
    // A comma inside an ordinary sentence ("Plan campaigns, track CAC …") is not a list.
    const sentence = /[.!?]$/.test(line) && body.split(/\s+/).length > 8;
    const listy = BULLET.test(line) || (section !== 'GENERAL' && !sentence) || (body !== line && /[,;|]/.test(body));
    // 1) list items -> phrases
    if (listy) {
      // Brackets split too: "message queues (BullMQ, Kafka)" -> "message queues", "BullMQ", "Kafka".
      for (const item of body.replace(BULLET, '').split(/[,;|()[\]]|\s\/\s|\band\b|\bor\b/i)) {
        const p = asPhrase(item);
        if (p) add(p, section, 3);
      }
    }
    // 2) technical tokens anywhere
    for (const w of line.split(/[\s,;()|]+/).map(clean)) if (w && isTechToken(w)) add(w, section, 2);
    // 3) word frequency (for terms repeated across the JD)
    for (const w of contentWords(line.replace(BULLET, ''))) {
      if (w.length < 3 || !/^[\p{L}][\p{L}\p{N}+#.-]*$/u.test(w)) continue;
      const k = w.toLowerCase();
      const c = counts.get(k);
      if (c) c.n++;
      else counts.set(k, { word: w, n: 1 });
    }
  }
  // Repeated single words, unless already part of a keyword phrase ("Ads" when "Google Ads" is one).
  const phraseWords = new Set([...found.keys()].filter((k) => k.includes(' ')).flatMap((k) => k.split(' ')));
  for (const { word, n } of counts.values()) if (n >= 2 && !phraseWords.has(word.toLowerCase())) add(word, 'GENERAL', n);

  return [...found.values()]
    .sort((a, b) => rank[b.importance] - rank[a.importance] || b.score - a.score)
    .slice(0, MAX_KEYWORDS)
    .map(({ term, importance }) => ({ term, importance }));
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whole-word, case-insensitive regex for a term; whitespace in the term matches any whitespace. */
export function verbatimPattern(term: string): RegExp {
  const body = term.trim().split(/\s+/).map(escape).join('\\s+');
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}+#])`, 'giu');
}

/** The full resume line around `index`, verbatim, cut to ~200 chars around the hit. */
function lineAt(text: string, index: number, length: number): string {
  const start = text.lastIndexOf('\n', index) + 1;
  const endNl = text.indexOf('\n', index + length);
  const end = endNl === -1 ? text.length : endNl;
  let s = start;
  let e = end;
  if (e - s > 200) {
    s = Math.max(start, index - 80);
    e = Math.min(end, index + length + 100);
  }
  return `${s > start ? '…' : ''}${text.slice(s, e).trim()}${e < end ? '…' : ''}`;
}

export interface AtsScore {
  score: number;
  keywordScore: number;
  titleMatched: boolean;
  keywords: AtsKeywordDto[];
}

export function scoreResume(resumeText: string, jd: string, jobTitle: string): AtsScore {
  const keywords: AtsKeywordDto[] = extractJdKeywords(jd, jobTitle).map(({ term, importance }) => {
    const hits = [...resumeText.matchAll(verbatimPattern(term))];
    const first = hits[0];
    return {
      term,
      importance,
      weight: WEIGHT[importance],
      matched: hits.length > 0,
      occurrences: hits.length,
      evidence: first ? lineAt(resumeText, first.index ?? 0, first[0].length) : null,
    };
  });
  const total = keywords.reduce((s, k) => s + k.weight, 0);
  const got = keywords.reduce((s, k) => s + (k.matched ? k.weight : 0), 0);
  const keywordScore = total ? (got / total) * 100 : 0;
  const titleMatched = jobTitle.trim() !== '' && verbatimPattern(jobTitle).test(resumeText);
  const score = keywordScore * KEYWORD_SHARE + (titleMatched ? 100 : 0) * TITLE_SHARE;
  return { score: Math.round(score), keywordScore: Math.round(keywordScore), titleMatched, keywords };
}
