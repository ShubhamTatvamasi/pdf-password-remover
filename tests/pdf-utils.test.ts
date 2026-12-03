import assert from 'node:assert/strict';
import test from 'node:test';
import { formatFileSize, pageCountLabel, unlockedFileName } from '../src/lib/pdf-utils.ts';
import { classifyQpdfError } from '../src/lib/qpdf-core.ts';

test('formats file sizes without noisy trailing zeros', () => {
  assert.equal(formatFileSize(0), '0 B');
  assert.equal(formatFileSize(1023), '1023 B');
  assert.equal(formatFileSize(1024), '1 KB');
  assert.equal(formatFileSize(1536), '1.5 KB');
  assert.equal(formatFileSize(10 * 1024 * 1024), '10 MB');
  assert.equal(formatFileSize(1024 ** 3), '1 GB');
  assert.equal(formatFileSize(-1), 'Unknown size');
});

test('creates safe, distinct output file names', () => {
  assert.equal(unlockedFileName('statement.pdf'), 'statement-unlocked.pdf');
  assert.equal(unlockedFileName('STATEMENT.PDF'), 'STATEMENT-unlocked.pdf');
  assert.equal(unlockedFileName('my.file.pdf'), 'my.file-unlocked.pdf');
  assert.equal(unlockedFileName('.pdf'), 'document-unlocked.pdf');
  assert.equal(unlockedFileName('invoice:2026.pdf'), 'invoice_2026-unlocked.pdf');
});

test('uses readable singular and plural page labels', () => {
  assert.equal(pageCountLabel(1), '1 page');
  assert.equal(pageCountLabel(2), '2 pages');
  assert.equal(pageCountLabel(null), 'Page count unavailable');
});

test('recognizes browser and Emscripten memory failures', () => {
  const memoryErrors = [
    'RuntimeError: memory access out of bounds',
    'RuntimeError: Out of bounds memory access',
    'Aborted(Cannot enlarge memory arrays)',
    'Array buffer allocation failed',
    'std::bad_alloc',
  ];
  memoryErrors.forEach((message) => {
    assert.equal(classifyQpdfError(new Error(message)), 'OUT_OF_MEMORY', message);
  });
});
