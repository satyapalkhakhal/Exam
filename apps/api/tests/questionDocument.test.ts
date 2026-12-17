// Question papers in Word/PDF: sections, inline and per-line options, answer keys and marks, all verbatim.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuestionDocument, pickSection, sectionToRows, splitOptions } from '../src/modules/questions/questionDocument.parser.js';
import { parseQuestionRows } from '../src/modules/questions/questionImport.parser.js';

const PAPER = `Online Internship Assessment
1. Brand Building Intern
Objective: Test brand understanding.
MCQ questions
1. What is the primary objective of brand building?
A. Increase followers only | B. Build recognition, trust and preference | C. Increase advertising spend | D. Increase website pages
2. What is CTR?
A. Click-Through Rate | B. Customer Trading Ratio | C. Campaign Tracking Report | D. Conversion Time Rate
Practical questions
3. Suggest one brand campaign, including its theme and channels. (5 marks)
Answer key: 1-B, 2-A.
2. Product Marketing Intern
Objective: Test product understanding.
MCQ questions
Q1) Which is a customer pain point?
(a) A problem a customer faces
(b) Product colour
(c) Employee feedback
(d) Company profit
Answer: A
Practical questions
2. Prepare a seven-day launch plan
covering channels and metrics.
Common questions for all candidates
Why do you want to join us?
Which fintech app do you admire and why?`;

test('sections, options and answers are read from the paper', () => {
  const s = parseQuestionDocument(PAPER);
  assert.deepEqual(s.map((x) => x.title), ['Brand Building Intern', 'Product Marketing Intern', 'Common questions for all candidates']);
  const [a, b, c] = s;
  assert.deepEqual(a!.questions.map((q) => [q.number, q.type, q.correct]), [[1, 'MCQ', 'B'], [2, 'MCQ', 'A'], [3, 'WRITTEN', null]]);
  assert.deepEqual(a!.questions[0]!.options, ['Increase followers only', 'Build recognition, trust and preference', 'Increase advertising spend', 'Increase website pages']);
  assert.equal(a!.questions[2]!.text, 'Suggest one brand campaign, including its theme and channels.');
  assert.equal(a!.questions[2]!.marks, 5);
  assert.deepEqual(b!.questions[0]!.options, ['A problem a customer faces', 'Product colour', 'Employee feedback', 'Company profit']);
  assert.equal(b!.questions[0]!.correct, 'A');
  assert.equal(b!.questions[1]!.text, 'Prepare a seven-day launch plan covering channels and metrics.');
  assert.deepEqual(c!.questions.map((q) => q.text), ['Why do you want to join us?', 'Which fintech app do you admire and why?']);
});

test('rows pass the spreadsheet checks with default marks', () => {
  const [a] = parseQuestionDocument(PAPER);
  const { rows, rowNumbers } = sectionToRows(a!, { mcqMarks: 2, writtenMarks: 10 });
  const out = parseQuestionRows(rows, new Set(), rowNumbers);
  assert.deepEqual(out.errors, []);
  assert.deepEqual(out.valid.map((v) => [v.type, v.maxMarks, v.correctOption]), [['MCQ', 2, 1], ['MCQ', 2, 0], ['WRITTEN', 5, null]]);
});

test('an MCQ without an answer is flagged, not guessed', () => {
  const [s] = parseQuestionDocument('1. Which is red?\nA. Sky | B. Blood | C. Grass | D. Snow');
  const out = parseQuestionRows(sectionToRows(s!, { mcqMarks: 1, writtenMarks: 10 }).rows, new Set(), [1]);
  assert.equal(out.valid.length, 0);
  assert.equal(out.errors[0]!.field, 'correct_option');
});

test('splitOptions keeps option text verbatim and ignores letter-like text inside', () => {
  assert.deepEqual(splitOptions('A. ₹10 | B. ₹100 | C. ₹1,000 | D. ₹10,000')!.map((o) => o.text), ['₹10', '₹100', '₹1,000', '₹10,000']);
  assert.deepEqual(splitOptions('(a) Yes  (b) No')!.map((o) => o.text), ['Yes', 'No']);
  assert.deepEqual(splitOptions('A. Plan A. then B')!.map((o) => o.text), ['Plan A. then B']);
  assert.equal(splitOptions('Apple pie'), null);
});

test('the section matching the job profile is picked first', () => {
  const s = parseQuestionDocument(PAPER);
  assert.equal(pickSection(s, 'Product Marketing Intern'), 1);
  assert.equal(pickSection(s, 'Unknown'), 0);
});
