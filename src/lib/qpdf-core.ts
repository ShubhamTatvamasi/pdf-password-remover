import type { PdfErrorCode, PdfInspection } from './pdf-types.ts';

export type QpdfResult = {
  code: number;
  stdout: string;
  stderr: string;
};

export type QpdfRunner = (args: string[]) => QpdfResult;

export class QpdfOperationError extends Error {
  readonly stderr: string;

  constructor(message: string, stderr = '') {
    super(message);
    this.name = 'QpdfOperationError';
    this.stderr = stderr;
  }
}

const succeeded = (code: number) => code === 0 || code === 3;

/**
 * QPDF uses special exit codes for these two inspection commands:
 * --is-encrypted: 0 = encrypted, 2 = not encrypted
 * --requires-password: 0 = required, 3 = encrypted and accessible
 */
export function inspectPdf(run: QpdfRunner, inputPath: string): PdfInspection {
  const encryption = run(['--is-encrypted', inputPath]);

  if (encryption.code === 0) {
    const password = run(['--requires-password', inputPath]);

    if (password.code === 0) return { encrypted: true, needsPassword: true };
    if (password.code === 3) return { encrypted: true, needsPassword: false };

    throw new QpdfOperationError('Could not inspect PDF password protection', password.stderr);
  }

  if (encryption.code === 2) {
    // Exit 2 can also mean a malformed file. Reading the page tree confirms
    // readability without invoking optional stream decoders or linearization
    // hint-table checks.
    const pages = run(['--show-npages', inputPath]);
    if (succeeded(pages.code) && /^\d+$/.test(pages.stdout.trim())) {
      return { encrypted: false, needsPassword: false };
    }
  }

  throw new QpdfOperationError('Could not read PDF', encryption.stderr);
}

export function decryptPdf(
  run: QpdfRunner,
  inputPath: string,
  outputPath: string,
  password: string,
): { pageCount: number | null; hasWarnings: boolean } {
  const passwordArgs = password ? [`--password=${password}`] : [];

  // --requires-password has an unambiguous "still needs a password" exit
  // code, unlike a general decrypt failure (which can also mean damage).
  const access = run([...passwordArgs, '--requires-password', inputPath]);
  if (access.code === 0) {
    throw new QpdfOperationError('Invalid password', access.stderr);
  }
  if (access.code !== 3) {
    throw new QpdfOperationError('Could not access encrypted PDF', access.stderr);
  }

  // Encryption removal does not require decompression. Preserving streams
  // avoids optional decoder attack surface, reduces CPU/memory use, and keeps
  // the original compressed content unchanged.
  const decryption = run([...passwordArgs, '--decrypt', '--decode-level=none', inputPath, outputPath]);
  if (!succeeded(decryption.code)) {
    throw new QpdfOperationError('Could not decrypt PDF', decryption.stderr);
  }

  // Avoid --check here: its optional linearization checks are unrelated to
  // decryption and can parse attacker-controlled hint tables. Verify the two
  // properties we actually need: no encryption and a readable page tree.
  const encryption = run(['--is-encrypted', outputPath]);
  if (encryption.code !== 2) {
    throw new QpdfOperationError('Decrypted PDF is still encrypted', encryption.stderr);
  }

  const pages = run(['--show-npages', outputPath]);
  const parsedCount = Number.parseInt(pages.stdout.trim(), 10);
  if (!succeeded(pages.code) || !Number.isFinite(parsedCount)) {
    throw new QpdfOperationError('Decrypted PDF failed verification', pages.stderr);
  }

  return {
    pageCount: parsedCount,
    hasWarnings: decryption.code === 3 || pages.code === 3,
  };
}

export function classifyQpdfError(error: unknown): PdfErrorCode {
  const detail = error instanceof Error ? `${error.message} ${'stderr' in error ? String(error.stderr) : ''}` : String(error);
  const normalized = detail.toLowerCase();

  if (/invalid password|incorrect password|password.*(wrong|invalid)/.test(normalized)) {
    return 'WRONG_PASSWORD';
  }
  if (/unsupported.*(encryption|security)|unsupported encryption filter|unknown security handler/.test(normalized)) {
    return 'UNSUPPORTED_ENCRYPTION';
  }
  if (/out of memory|memory access out of bounds|out of bounds memory access|cannot enlarge memory|array buffer allocation failed|allocation failed|bad_alloc|abort\(/.test(normalized)) {
    return 'OUT_OF_MEMORY';
  }
  if (/wasm|fetch|instantiate|compile|network/.test(normalized)) {
    return 'WASM_LOAD_FAILED';
  }
  if (error instanceof QpdfOperationError) return 'INVALID_PDF';

  return 'PROCESSING_FAILED';
}
