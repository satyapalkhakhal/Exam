import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROJECT_DOCUMENT_MAX_BYTES } from '@exam/shared';
import { DOCUMENT_ACCEPT, documentProblem } from '../src/lib/projectDocument.js';

test('documentProblem accepts the Office and PDF types, any case', () => {
  for (const name of ['pitch.pdf', 'Plan.DOCX', 'old.doc', 'deck.pptx', 'deck.ppt', 'model.xlsx', 'model.xls']) {
    assert.equal(documentProblem({ name, size: 1000 }), null, name);
  }
});

test('documentProblem refuses other types, no extension, and files over the limit', () => {
  assert.equal(documentProblem({ name: 'project.zip', size: 10 }), 'Choose a PDF, Word, PowerPoint or Excel file.');
  assert.equal(documentProblem({ name: 'notes', size: 10 }), 'Choose a PDF, Word, PowerPoint or Excel file.');
  assert.equal(documentProblem({ name: 'photo.png', size: 10 }), 'Choose a PDF, Word, PowerPoint or Excel file.');
  assert.equal(documentProblem({ name: 'big.pdf', size: PROJECT_DOCUMENT_MAX_BYTES + 1 }), 'The file is larger than 25 MB.');
  assert.equal(documentProblem({ name: 'edge.pdf', size: PROJECT_DOCUMENT_MAX_BYTES }), null);
});

test('the picker accept list names every allowed extension', () => {
  assert.equal(DOCUMENT_ACCEPT, '.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx');
});
