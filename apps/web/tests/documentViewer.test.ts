import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strToU8, zipSync } from 'fflate';
import { clipSheet, columnName, decodeXml, pptxSlides, rendererFor, SHEET_MAX_COLS, SHEET_MAX_ROWS, slideParagraphs, SLIDES_MAX } from '../src/lib/documentViewer.js';

test('rendererFor picks a renderer by extension; old binary Word/PowerPoint are download-only', () => {
  assert.equal(rendererFor('pitch.PDF'), 'pdf');
  assert.equal(rendererFor('report.docx'), 'docx');
  assert.equal(rendererFor('model.xlsx'), 'sheet');
  assert.equal(rendererFor('model.xls'), 'sheet');
  assert.equal(rendererFor('deck.pptx'), 'slides');
  assert.equal(rendererFor('old.doc'), 'none');
  assert.equal(rendererFor('old.ppt'), 'none');
  assert.equal(rendererFor('noext'), 'none');
});

test('decodeXml handles named and numeric entities and leaves junk alone', () => {
  assert.equal(decodeXml('A &amp; B &lt;5&gt; &quot;x&quot; &apos;y&apos; &#8377; &#x20B9;'), 'A & B <5> "x" \'y\' ₹ ₹');
  assert.equal(decodeXml('&bogus; &#xFFFFFFF;'), '&bogus; &#xFFFFFFF;');
});

const slideXml = (...paras: string[][]) =>
  `<p:sld><p:cSld><p:spTree>${paras.map((runs) => `<a:p>${runs.map((r) => `<a:r><a:rPr lang="en"/><a:t>${r}</a:t></a:r>`).join('')}</a:p>`).join('')}<a:p><a:endParaRPr/></a:p></p:spTree></p:cSld></p:sld>`;

test('slideParagraphs joins runs per paragraph and skips empty ones', () => {
  assert.deepEqual(slideParagraphs(slideXml(['Client ', 'goals'], ['Grow &amp; protect'])), ['Client goals', 'Grow & protect']);
  assert.deepEqual(slideParagraphs('<p:sld/>'), []);
});

test('pptxSlides follows presentation order, not file numbers', () => {
  const pptx = zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'ppt/presentation.xml': strToU8('<p:presentation><p:sldIdLst><p:sldId id="256" r:id="rId3"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst></p:presentation>'),
    'ppt/_rels/presentation.xml.rels': strToU8('<Relationships><Relationship Id="rId2" Type="slide" Target="slides/slide1.xml"/><Relationship Id="rId3" Type="slide" Target="slides/slide2.xml"/></Relationships>'),
    'ppt/slides/slide1.xml': strToU8(slideXml(['Second'])),
    'ppt/slides/slide2.xml': strToU8(slideXml(['First'], ['Point'])),
    'ppt/media/image1.png': new Uint8Array([1, 2, 3]),
  });
  const { slides, truncated } = pptxSlides(pptx);
  assert.equal(truncated, false);
  assert.deepEqual(slides, [
    { number: 1, paragraphs: ['First', 'Point'] },
    { number: 2, paragraphs: ['Second'] },
  ]);
});

test('pptxSlides falls back to slide numbers, and refuses a file with no slides', () => {
  const pptx = zipSync({ 'ppt/slides/slide10.xml': strToU8(slideXml(['Ten'])), 'ppt/slides/slide2.xml': strToU8(slideXml(['Two'])) });
  assert.deepEqual(pptxSlides(pptx).slides.map((s) => s.paragraphs[0]), ['Two', 'Ten']);
  assert.throws(() => pptxSlides(zipSync({ 'word/document.xml': strToU8('<w/>') })), /No slides/);
  assert.throws(() => pptxSlides(new Uint8Array([1, 2, 3])));
});

test('pptxSlides caps very long decks', () => {
  const files: Record<string, Uint8Array> = {};
  for (let i = 1; i <= SLIDES_MAX + 2; i += 1) files[`ppt/slides/slide${i}.xml`] = strToU8(slideXml([`S${i}`]));
  const { slides, truncated } = pptxSlides(zipSync(files));
  assert.equal(slides.length, SLIDES_MAX);
  assert.equal(truncated, true);
});

test('clipSheet pads rows, stringifies cells and reports cuts', () => {
  assert.deepEqual(clipSheet([['a', 1], [null, undefined, true]]), { rows: [['a', '1', ''], ['', '', 'true']], cols: 3, truncated: false });
  assert.deepEqual(clipSheet([]), { rows: [], cols: 0, truncated: false });
  const tall = clipSheet(Array.from({ length: SHEET_MAX_ROWS + 1 }, () => ['x']));
  assert.equal(tall.rows.length, SHEET_MAX_ROWS);
  assert.equal(tall.truncated, true);
  const wide = clipSheet([Array.from({ length: SHEET_MAX_COLS + 5 }, () => 'x')]);
  assert.equal(wide.cols, SHEET_MAX_COLS);
  assert.equal(wide.truncated, true);
});

test('columnName gives spreadsheet letters', () => {
  assert.deepEqual([0, 25, 26, 51, 52, 701, 702].map(columnName), ['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA']);
});
