// modules/ats/ats.parser.ts
// Verbatim resume parsing: contact details and sections are cut out of the
// extracted text exactly as written. Nothing is summarised, normalised or
// inferred, so whatever the report shows can be found word for word in the file.

import type { AtsParsedResumeDto, AtsResumeSectionDto } from '@exam/shared';

type Kind = AtsResumeSectionDto['kind'];

// Heading words per section kind. A line is a heading when, minus trailing
// ':' and decoration, it is one of these (or "<word> <one of these>").
const HEADINGS: [Kind, RegExp][] = [
  ['SUMMARY', /^(professional |career )?(summary|profile|objective|about( me)?|overview)$/],
  ['EXPERIENCE', /^((work|professional|relevant|industry) )?(experience|employment( history)?|work history|internships?|career history)$/],
  ['EDUCATION', /^(education(al)?( qualifications?| background| details)?|academic (qualifications?|details|background)|academics|qualifications?)$/],
  ['SKILLS', /^((technical|key|core|soft|professional|it) )?(skills|skill set|competenc(y|ies)|expertise|technologies|tools( and technologies)?|tech stack)$/],
  ['PROJECTS', /^((academic|personal|key|major|minor) )?projects?$/],
  ['CERTIFICATIONS', /^(certifications?|certificates?|licen[cs]es( and certifications)?|courses|trainings?)$/],
  ['ACHIEVEMENTS', /^(achievements?|awards?( and achievements)?|honou?rs|accomplishments|extra[- ]?curricular( activities)?|positions? of responsibility|activities|publications)$/],
  ['CONTACT', /^(contact( details| information)?|personal (details|information))$/],
  ['OTHER', /^(languages|hobbies|interests|declaration|references|strengths)$/],
];

const headingKey = (line: string): string =>
  line
    .toLowerCase()
    .replace(/[•·▪●■◆►\-–—_=*#|:]+/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim();

/** The section kind when `line` is a heading, else null. */
export function headingKind(line: string): Kind | null {
  if (line.length > 50 || line.split(/\s+/).length > 5) return null;
  const key = headingKey(line);
  if (!key) return null;
  for (const [kind, re] of HEADINGS) if (re.test(key)) return kind;
  return null;
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// Indian and international numbers: optional +cc, 10–13 digits with spaces/dashes/brackets.
const PHONE = /(?<![\w+])(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{2,5}\)?[\s-]?)?\d{3,5}[\s-]?\d{4,5}(?!\w)/g;
const LINK = /\b(?:https?:\/\/|www\.)[^\s<>()]+|\b(?:linkedin\.com|github\.com|gitlab\.com|leetcode\.com|behance\.net)\/[^\s<>()]+/gi;

const uniq = (xs: string[]): string[] => [...new Set(xs.map((x) => x.replace(/[.,;)]+$/, '')))];

export function parseResume(text: string): AtsParsedResumeDto {
  const emails = uniq(text.match(EMAIL) ?? []);
  const phones = uniq((text.match(PHONE) ?? []).filter((p) => {
    const digits = p.replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 13;
  }).map((p) => p.trim()));
  const links = uniq(text.match(LINK) ?? []);

  const sections: AtsResumeSectionDto[] = [];
  let current: AtsResumeSectionDto = { heading: '', kind: 'CONTACT', text: '' };
  const lines: string[] = [];
  const flush = () => {
    current.text = lines.join('\n').trim();
    if (current.text || current.heading) sections.push(current);
    lines.length = 0;
  };
  for (const line of text.split('\n')) {
    const kind = headingKind(line);
    if (kind) {
      flush();
      current = { heading: line.trim(), kind, text: '' };
    } else {
      lines.push(line);
    }
  }
  flush();
  // Text before the first heading is usually the name/contact block; keep it untitled.
  if (sections[0] && sections[0].heading === '') sections[0].kind = 'CONTACT';

  const wordCount = (text.match(/[\p{L}\p{N}][\p{L}\p{N}'+#.-]*/gu) ?? []).length;
  return { emails, phones, links, wordCount, sections };
}
