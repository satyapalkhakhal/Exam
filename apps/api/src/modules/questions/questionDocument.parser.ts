// modules/questions/questionDocument.parser.ts
// A question paper written in Word or PDF -> the same rows a CSV import gives,
// so the usual checks (parseQuestionRows), preview and confirm apply unchanged.
// Text is taken verbatim: question and option wording is never rewritten; only
// numbering, option letters and "(5 marks)" tags are cut off.
//
// What it understands (case-insensitive):
//   Section titles   a short line followed by "Objective: …" or a type line
//                    ("MCQ questions", "Practical questions"), or "Section B …",
//                    or a short line about "… questions for all …"
//   Type lines       MCQ / Multiple choice / Objective questions -> MCQ
//                    Practical / Written / Subjective / Descriptive / Case study -> WRITTEN
//   Questions        "1. …", "1) …", "Q1. …", "Q.1 …"; in a written part an
//                    unnumbered line ending in "?" is a question too
//   Options          one line "A. x | B. y | C. z | D. w", "(a) x  (b) y …",
//                    or one option per line ("A. x", "a) x", "(A) x")
//   Answers          "Answer: B" / "Ans - B" under a question, or a section
//                    line "Answer key: 1-B, 2-C, 3) A, 4: D"
//   Marks            "(5 marks)" / "[10 Marks]" at the end of a question;
//                    otherwise the defaults passed in (MCQ / written)
// A question with options is an MCQ, one without is written.

export interface DocQuestion {
  /** Number as written in the document, or the running count when unnumbered. */
  number: number;
  type: 'MCQ' | 'WRITTEN';
  text: string;
  options: string[];
  correct: string | null;
  marks: number | null;
}

export interface DocSection {
  title: string;
  questions: DocQuestion[];
}

const TYPE_MCQ = /^(mcq|multiple[- ]choice|objective)(\s+type)?\s+questions?\b/i;
const TYPE_WRITTEN = /^(practical|written|subjective|descriptive|long[- ]answer|short[- ]answer|case[- ]stud(y|ies)|scenario)(\s+(type|based))?(\s+questions?)?\s*:?\s*$/i;
const OBJECTIVE_LINE = /^objective\s*:/i;
const SECTION_WORD = /^(\d+[.)]\s*)?(section|part)\s+[\w-]+/i;
const ANSWER_KEY = /^answer\s*key\s*[:\-–]?/i;
const ANSWER_LINE = /^(correct\s+)?(answer|ans)\.?\s*[:\-–]\s*\(?([A-Da-d])\)?(?![\p{L}\p{N}])/iu;
const QUESTION = /^(?:Q(?:uestion)?\s*\.?\s*)?(\d{1,3})\s*[.):]\s*(.+)$/i;
const OPTION_START = /^\(?([A-Da-d])[.)]\s*(.*)$/;
const MARKS_TAIL = /\s*[([]\s*(\d+(?:\.\d+)?)\s*marks?\s*[)\]]\s*$/i;

const isTypeLine = (l: string) => (TYPE_MCQ.test(l) && !OBJECTIVE_LINE.test(l)) || TYPE_WRITTEN.test(l);

/** "A. x | B. y …" / "(a) x  (b) y" -> [x, y, …]; null when the line is not an options line. */
export function splitOptions(line: string): { letter: string; text: string }[] | null {
  const first = OPTION_START.exec(line);
  if (!first) return null;
  // Labels after a '|' or a tab / 2+ spaces, or "x (b) y" style.
  const re = /(?:^|\s*\|\s*|\t+|\s{2,}|\s+(?=\([A-Da-d]\)))\(?([A-Da-d])[.)]\s*/g;
  const marks: { letter: string; start: number; end: number }[] = [];
  for (const m of line.matchAll(re)) marks.push({ letter: m[1]!.toUpperCase(), start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
  // Letters must run A, B, C… in order; otherwise it's just one option whose text contains "x. ".
  const inOrder = marks.filter((m, i) => m.letter === 'ABCD'[i]);
  const use = inOrder.length === marks.length && marks.length > 1 ? marks : [{ letter: first[1]!.toUpperCase(), start: 0, end: line.length - first[2]!.length }];
  return use.map((m, i) => ({ letter: m.letter, text: line.slice(m.end, i + 1 < use.length ? use[i + 1]!.start : undefined).trim() }));
}

function takeMarks(text: string): { text: string; marks: number | null } {
  const m = MARKS_TAIL.exec(text);
  return m ? { text: text.slice(0, m.index).trim(), marks: Number(m[1]) } : { text, marks: null };
}

export function parseQuestionDocument(text: string): DocSection[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
  const sections: DocSection[] = [];
  let section: DocSection | null = null;
  let mode: 'MCQ' | 'WRITTEN' | null = null;
  let q: DocQuestion | null = null;
  let count = 0;

  const startSection = (title: string) => {
    section = { title: title.replace(/^\d+[.)]\s*/, '').replace(/:$/, '').trim(), questions: [] };
    sections.push(section);
    mode = null;
    q = null;
    count = 0;
  };
  const current = (): DocSection => section ?? (startSection(''), section!);
  const addQuestion = (number: number | null, raw: string) => {
    const { text: t, marks } = takeMarks(raw);
    const s = current(); // may open the untitled first section, which resets q and count
    count = number ?? count + 1;
    q = { number: count, type: mode === 'WRITTEN' ? 'WRITTEN' : 'MCQ', text: t, options: [], correct: null, marks };
    s.questions.push(q);
  };
  const isTitle = (i: number): boolean => {
    const l = lines[i]!;
    if (l.length > 120 || /[?]$/.test(l) || OBJECTIVE_LINE.test(l) || OPTION_START.test(l) || isTypeLine(l) || ANSWER_KEY.test(l) || ANSWER_LINE.test(l)) return false;
    if (SECTION_WORD.test(l)) return true;
    const next = lines[i + 1] ?? '';
    if (OBJECTIVE_LINE.test(next)) return true;
    // Before a type line: a title, unless it is a numbered question closing the previous part.
    if (isTypeLine(next)) return !(q && QUESTION.test(l));
    return /\bquestions\b.*\b(all|every)\b|\bcommon questions\b/i.test(l) && l.length <= 80;
  };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (ANSWER_KEY.test(l)) {
      const s = current();
      for (const m of l.replace(ANSWER_KEY, '').matchAll(/(\d{1,3})\s*[-–:.)=]\s*\(?([A-Da-d])\)?/g)) {
        const target = s.questions.find((x) => x.number === Number(m[1]) && x.options.length > 0);
        if (target && !target.correct) target.correct = m[2]!.toUpperCase();
      }
      q = null;
      continue;
    }
    if (isTitle(i)) {
      startSection(l);
      if (/\bquestions\b/i.test(l) && !TYPE_MCQ.test(l)) mode = 'WRITTEN';
      continue;
    }
    if (OBJECTIVE_LINE.test(l)) continue;
    if (TYPE_MCQ.test(l)) { mode = 'MCQ'; q = null; continue; }
    if (TYPE_WRITTEN.test(l)) { mode = 'WRITTEN'; q = null; continue; }

    const ans = ANSWER_LINE.exec(l);
    if (ans && q) {
      (q as DocQuestion).correct = ans[3]!.toUpperCase();
      continue;
    }
    const cur = q as DocQuestion | null;
    if (cur && mode !== 'WRITTEN') {
      const opts = splitOptions(l);
      if (opts && (cur.options.length > 0 || opts[0]!.letter === 'A')) {
        for (const o of opts) cur.options.push(o.text);
        continue;
      }
    }
    const num = QUESTION.exec(l);
    if (num) {
      addQuestion(Number(num[1]), num[2]!);
      continue;
    }
    // Unnumbered: a question in a written part (or any line ending "?" when no question is open),
    // else more text of the open question.
    if (cur && cur.options.length === 0 && !/[?.:]$/.test(cur.text)) {
      const { text: t, marks } = takeMarks(`${cur.text} ${l}`);
      cur.text = t;
      cur.marks ??= marks;
    } else if (mode === 'WRITTEN' || /\?$/.test(l)) {
      addQuestion(null, l);
    }
  }

  for (const s of sections) for (const x of s.questions) x.type = x.options.length > 0 ? 'MCQ' : 'WRITTEN';
  return sections.filter((s) => s.questions.length > 0);
}

/** Rows in the CSV template's shape, for parseQuestionRows. */
export function sectionToRows(s: DocSection, defaults: { mcqMarks: number; writtenMarks: number }): { rows: Record<string, string>[]; rowNumbers: number[] } {
  const rows = s.questions.map((x) => ({
    type: x.type,
    question_text: x.text,
    max_marks: String(x.marks ?? (x.type === 'MCQ' ? defaults.mcqMarks : defaults.writtenMarks)),
    evaluator_guidance: '',
    display_order: '',
    option_a: x.options[0] ?? '',
    option_b: x.options[1] ?? '',
    option_c: x.options[2] ?? '',
    option_d: x.options[3] ?? '',
    correct_option: x.type === 'MCQ' ? (x.correct ?? '') : '',
    difficulty: '',
  }));
  return { rows, rowNumbers: s.questions.map((x) => x.number) };
}

/** The section whose title names the job profile (verbatim, case-insensitive), else the first. */
export function pickSection(sections: DocSection[], jobProfileName: string): number {
  const name = jobProfileName.trim().toLowerCase();
  if (!name) return 0;
  const i = sections.findIndex((s) => {
    const t = s.title.toLowerCase();
    return t && (t.includes(name) || name.includes(t));
  });
  return i === -1 ? 0 : i;
}
