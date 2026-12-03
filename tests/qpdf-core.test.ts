import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import createModule, { type QpdfInstance } from '@soulehshaikh99/qpdf-wasm';
import {
  classifyQpdfError,
  decryptPdf,
  inspectPdf,
  QpdfOperationError,
  type QpdfRunner,
} from '../src/lib/qpdf-core.ts';
import { createSamplePdf } from './helpers/create-pdf.ts';

let qpdf: QpdfInstance;
let run: QpdfRunner;
const stdout: string[] = [];
const stderr: string[] = [];
const originalLog = console.log;
const originalError = console.error;

before(async () => {
  console.log = (...lines: unknown[]) => stdout.push(lines.map(String).join(' '));
  console.error = (...lines: unknown[]) => stderr.push(lines.map(String).join(' '));
  qpdf = await createModule();
  run = (args) => {
    const stdoutStart = stdout.length;
    const stderrStart = stderr.length;
    const code = qpdf.callMain(args);
    return {
      code,
      stdout: stdout.slice(stdoutStart).join('\n'),
      stderr: stderr.slice(stderrStart).join('\n'),
    };
  };
  qpdf.FS.writeFile('/plain.pdf', createSamplePdf());
});

after(() => {
  console.log = originalLog;
  console.error = originalError;
  // Emscripten's Node adapter mirrors the last CLI exit code into the host
  // process. Expected qpdf failures above must not fail the test process.
  process.exitCode = 0;
});

test('recognizes a structurally valid unencrypted PDF', () => {
  assert.deepEqual(inspectPdf(run, '/plain.pdf'), { encrypted: false, needsPassword: false });
});

test('decrypts AES-256 PDFs with either user or owner password', () => {
  const encrypted = run([
    '/plain.pdf', '--encrypt', '--user-password=user secret', '--owner-password=owner secret',
    '--bits=256', '--', '/locked.pdf',
  ]);
  assert.equal(encrypted.code, 0, encrypted.stderr);
  assert.deepEqual(inspectPdf(run, '/locked.pdf'), { encrypted: true, needsPassword: true });

  const wrong = run(['--password=wrong', '--decrypt', '/locked.pdf', '/wrong.pdf']);
  assert.equal(wrong.code, 2);
  const wrongError = new QpdfOperationError('Could not decrypt PDF', wrong.stderr);
  assert.equal(classifyQpdfError(wrongError), 'WRONG_PASSWORD');
  assert.throws(
    () => decryptPdf(run, '/locked.pdf', '/wrong-verified.pdf', 'wrong'),
    (error) => classifyQpdfError(error) === 'WRONG_PASSWORD',
  );

  const userResult = decryptPdf(run, '/locked.pdf', '/user-unlocked.pdf', 'user secret');
  assert.equal(userResult.pageCount, 1);
  assert.deepEqual(inspectPdf(run, '/user-unlocked.pdf'), { encrypted: false, needsPassword: false });

  const ownerResult = decryptPdf(run, '/locked.pdf', '/owner-unlocked.pdf', 'owner secret');
  assert.equal(ownerResult.pageCount, 1);
  assert.deepEqual(inspectPdf(run, '/owner-unlocked.pdf'), { encrypted: false, needsPassword: false });
});

test('removes owner-only restrictions without an open password', () => {
  const encrypted = run([
    '/plain.pdf', '--encrypt', '--user-password=', '--owner-password=owner',
    '--bits=256', '--print=none', '--', '/restricted.pdf',
  ]);
  assert.equal(encrypted.code, 0, encrypted.stderr);
  assert.deepEqual(inspectPdf(run, '/restricted.pdf'), { encrypted: true, needsPassword: false });

  const result = decryptPdf(run, '/restricted.pdf', '/restriction-free.pdf', '');
  assert.equal(result.pageCount, 1);
  assert.deepEqual(inspectPdf(run, '/restriction-free.pdf'), { encrypted: false, needsPassword: false });
});

test('rejects malformed files instead of reporting them as unencrypted', () => {
  qpdf.FS.writeFile('/broken.pdf', new TextEncoder().encode('not a pdf'));
  assert.throws(() => inspectPdf(run, '/broken.pdf'), QpdfOperationError);
});
