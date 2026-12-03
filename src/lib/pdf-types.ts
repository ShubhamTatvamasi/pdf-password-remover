export type PdfErrorCode =
  | 'WRONG_PASSWORD'
  | 'INVALID_PDF'
  | 'UNSUPPORTED_ENCRYPTION'
  | 'OUT_OF_MEMORY'
  | 'WASM_LOAD_FAILED'
  | 'PROCESSING_FAILED';

export type PdfInspection = {
  encrypted: boolean;
  needsPassword: boolean;
};

export type WorkerRequest =
  | { action: 'inspect'; file: File }
  | { action: 'decrypt'; file: File; password: string };

export type WorkerResponse =
  | { kind: 'inspection'; inspection: PdfInspection }
  | {
      kind: 'success';
      bytes: Uint8Array;
      pageCount: number | null;
      hasWarnings: boolean;
    }
  | { kind: 'error'; error: PdfErrorCode };
