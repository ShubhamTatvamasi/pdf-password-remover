/// <reference types="vite/client" />

import createModule, { type QpdfInstance } from '@soulehshaikh99/qpdf-wasm';
import wasmUrl from '@soulehshaikh99/qpdf-wasm/dist/qpdf.wasm?url';
import { classifyQpdfError, decryptPdf, inspectPdf, type QpdfRunner } from '../lib/qpdf-core.ts';
import type { WorkerRequest, WorkerResponse } from '../lib/pdf-types.ts';

const INPUT_DIRECTORY = '/input';
const INPUT_PATH = `${INPUT_DIRECTORY}/document.pdf`;
const OUTPUT_PATH = '/unlocked.pdf';

function createRunner(qpdf: QpdfInstance, stdout: string[], stderr: string[]): QpdfRunner {
  return (args) => {
    const stdoutStart = stdout.length;
    const stderrStart = stderr.length;
    const code = qpdf.callMain(args);

    return {
      code,
      stdout: stdout.slice(stdoutStart).join('\n'),
      stderr: stderr.slice(stderrStart).join('\n'),
    };
  };
}

function respond(message: WorkerResponse, transfer: Transferable[] = []) {
  self.postMessage(message, { transfer });
}

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const originalLog = console.log;
  const originalError = console.error;

  // This optimized Emscripten build binds console methods during module
  // initialization. Capture them before that happens, inside this isolated
  // worker, so CLI output never leaks into the user's browser console.
  console.log = (...lines: unknown[]) => stdout.push(lines.map(String).join(' '));
  console.error = (...lines: unknown[]) => stderr.push(lines.map(String).join(' '));

  try {
    const qpdf = await createModule({ locateFile: () => wasmUrl, noInitialRun: true });
    qpdf.FS.mkdir(INPUT_DIRECTORY);
    qpdf.FS.mount(
      qpdf.WORKERFS,
      { blobs: [{ name: 'document.pdf', data: data.file }] },
      INPUT_DIRECTORY,
    );

    const run = createRunner(qpdf, stdout, stderr);

    if (data.action === 'inspect') {
      respond({ kind: 'inspection', inspection: inspectPdf(run, INPUT_PATH) });
      return;
    }

    const result = decryptPdf(run, INPUT_PATH, OUTPUT_PATH, data.password);
    // Copy out of the virtual filesystem before transferring to the page.
    const bytes = qpdf.FS.readFile(OUTPUT_PATH).slice();

    respond({ kind: 'success', bytes, ...result }, [bytes.buffer]);
  } catch (error) {
    respond({ kind: 'error', error: classifyQpdfError(error) });
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
};
