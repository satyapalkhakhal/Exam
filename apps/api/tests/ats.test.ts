// ATS: verbatim JD keyword extraction, whole-word matching (with synonyms, spellings, plurals) and quoted evidence, resume sections, DOCX text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { extractJdKeywords, findKeyword, scoreResume, verbatimPattern } from '../src/modules/ats/ats.scorer.js';
import { parseResume } from '../src/modules/ats/ats.parser.js';
import { extractResumeText } from '../src/modules/ats/ats.extract.js';

const JD = `Backend Engineer
We build trading platforms for retail investors.
Requirements:
- Node.js, TypeScript
- PostgreSQL and Redis
- REST API design
Good to have:
- Kubernetes
- C++
Responsibilities
Design APIs and services. Own services in production. Work with PostgreSQL daily.`;

const RESUME = `Asha Rao
asha.rao@example.com | +91 98765 43210 | linkedin.com/in/asharao
Summary
Backend Engineer with 3 years in Node.js.
Skills
Node.js, Typescript, Postgres, Redis, C++
Experience
Built REST API design guidelines for a payments team.`;

test('JD keywords are taken verbatim, with requirement sections ranked first', () => {
  const kws = extractJdKeywords(JD, 'Backend Engineer');
  const terms = kws.map((k) => k.term);
  for (const t of ['Node.js', 'TypeScript', 'PostgreSQL', 'Redis', 'REST API design', 'Kubernetes', 'C++']) assert.ok(terms.includes(t), t);
  assert.equal(kws.find((k) => k.term === 'Node.js')!.importance, 'REQUIRED');
  assert.equal(kws.find((k) => k.term === 'Kubernetes')!.importance, 'PREFERRED');
  assert.ok(!terms.some((t) => t.toLowerCase() === 'backend engineer'), 'job title is scored separately');
});

test('a term alone matches case-insensitive whole words, no partial words', () => {
  assert.ok(verbatimPattern('TypeScript').test('Typescript'));
  assert.ok(!verbatimPattern('PostgreSQL').test('Postgres'));
  assert.ok(!verbatimPattern('Java').test('JavaScript'));
  assert.ok(!verbatimPattern('C').test('C++'));
  assert.ok(verbatimPattern('C++').test('C++, Go'));
  assert.ok(verbatimPattern('REST API design').test('REST API\ndesign'));
});

test('score carries quoted evidence lines and the title bonus', () => {
  const s = scoreResume(RESUME, JD, 'Backend Engineer');
  const by = (t: string) => s.keywords.find((k) => k.term === t)!;
  // Synonym: the resume says Postgres.
  assert.equal(by('PostgreSQL').matched, true);
  assert.equal(by('PostgreSQL').evidence, 'Node.js, Typescript, Postgres, Redis, C++');
  assert.equal(by('Redis').evidence, 'Node.js, Typescript, Postgres, Redis, C++');
  assert.ok(RESUME.includes(by('REST API design').evidence!));
  assert.equal(s.titleMatched, true);
  assert.ok(s.score > 0 && s.score <= 100);
});

test('resume sections and contacts are cut out verbatim', () => {
  const p = parseResume(RESUME);
  assert.deepEqual(p.emails, ['asha.rao@example.com']);
  assert.deepEqual(p.phones, ['+91 98765 43210']);
  assert.deepEqual(p.links, ['linkedin.com/in/asharao']);
  assert.deepEqual(p.sections.map((x) => x.kind), ['CONTACT', 'SUMMARY', 'SKILLS', 'EXPERIENCE']);
  assert.equal(p.sections[2]!.text, 'Node.js, Typescript, Postgres, Redis, C++');
});

test('DOCX text is read paragraph by paragraph; .doc is unsupported', async () => {
  const xml = '<w:document><w:body><w:p><w:r><w:t>Skills &amp; Tools</w:t></w:r></w:p><w:p><w:r><w:t>Node.js</w:t></w:r><w:r><w:tab/><w:t>SQL</w:t></w:r></w:p></w:body></w:document>';
  const docx = zipSync({ 'word/document.xml': strToU8(xml) });
  const out = await extractResumeText(docx, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.deepEqual(out, { kind: 'ok', text: 'Skills & Tools\nNode.js SQL' });
  assert.deepEqual(await extractResumeText(new Uint8Array([1, 2]), 'application/msword'), { kind: 'unsupported' });
});

test('bracketed lists and leading action verbs give matchable keywords', () => {
  const jd = `Requirements:
- Redis and message queues (BullMQ, Kafka)
- Writing unit and integration tests
- Building REST APIs [Node.js]`;
  const terms = extractJdKeywords(jd, 'Backend Engineer').map((k) => k.term);
  for (const t of ['message queues', 'BullMQ', 'Kafka', 'unit', 'integration tests', 'REST APIs', 'Node.js']) assert.ok(terms.includes(t), `missing ${t}`);
  for (const t of terms) assert.ok(!/[()[\]]/.test(t) && !/^(writing|build)\b/i.test(t), `bad keyword ${t}`);
  const s = scoreResume('Wrote unit and integration tests. Kafka, BullMQ message queues. REST APIs in Node.js.', jd, 'Backend Engineer');
  assert.ok(s.keywords.find((k) => k.term === 'unit')?.matched);
  assert.ok(s.keywords.find((k) => k.term === 'message queues')?.matched);
});

test('synonyms, UK/US spellings and plurals match; short acronyms only in capitals', () => {
  const hit = (text: string, term: string) => findKeyword(text, term).length > 0;
  assert.ok(hit('Worked with NodeJS and K8s', 'Node.js'));
  assert.ok(hit('Worked with NodeJS and K8s', 'Kubernetes'));
  assert.ok(hit('Amazon Web Services certified', 'AWS'));
  assert.ok(hit('Built RESTful services', 'REST'));
  assert.ok(hit('Financial modeling, optimized SQL', 'Financial modelling'));
  assert.ok(hit('optimized SQL', 'optimised'));
  assert.ok(hit('Designed a public API', 'APIs'));
  assert.ok(hit('object-oriented programming', 'OOP'));
  assert.ok(hit('Back-end Engineer', 'Backend Engineer') === false, 'no split of one word into two');
  assert.ok(!hit('the rest of the team', 'REST'));
  assert.ok(!hit('solid track record', 'SOLID'));
  assert.ok(!hit('JavaScript', 'Java'));
  assert.ok(!hit('Postgres', 'MySQL'));
});

test('two JD spellings of one skill count once', () => {
  const terms = extractJdKeywords('Requirements:\n- PostgreSQL\n- Postgres\n- Redis', 'Backend Engineer').map((k) => k.term);
  assert.deepEqual(terms.filter((t) => /^postgre/i.test(t)), ['PostgreSQL']);
});

test('noun-like first words stay part of the skill', () => {
  const terms = extractJdKeywords('Requirements:\n- Lead generation\n- Design patterns\n- Build tools\n- Code review', 'Marketing').map((k) => k.term);
  for (const t of ['Lead generation', 'Design patterns', 'Build tools', 'Code review']) assert.ok(terms.includes(t), `missing ${t}`);
});
