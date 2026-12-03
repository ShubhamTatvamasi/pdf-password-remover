<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import {
    ArrowRight,
    Check,
    CircleAlert,
    Download,
    Eye,
    EyeOff,
    FileCheck2,
    FileText,
    FileUp,
    LoaderCircle,
    Lock,
    RotateCcw,
    ShieldCheck,
    Unlock,
    X,
  } from '@lucide/svelte';
  import type { PdfErrorCode, WorkerRequest, WorkerResponse } from '../lib/pdf-types.ts';
  import { formatFileSize, pageCountLabel, unlockedFileName } from '../lib/pdf-utils.ts';

  type Phase =
    | 'idle'
    | 'inspecting'
    | 'password'
    | 'ready'
    | 'processing'
    | 'success'
    | 'unencrypted'
    | 'error'
    | 'unsupported';

  let phase = $state<Phase>('idle');
  let file = $state<File | null>(null);
  let password = $state('');
  let showPassword = $state(false);
  let capsLockOn = $state(false);
  let isDragging = $state(false);
  let errorMessage = $state('');
  let downloadUrl = $state('');
  let outputName = $state('');
  let outputSize = $state(0);
  let pageCount = $state<number | null>(null);
  let hasWarnings = $state(false);
  let fileInput = $state<HTMLInputElement>();
  let passwordInput = $state<HTMLInputElement>();
  let primaryAction = $state<HTMLButtonElement | HTMLAnchorElement>();
  let activeWorker: Worker | null = null;
  let activeReject: ((error: Error) => void) | null = null;
  let operationId = 0;

  const isBusy = $derived(phase === 'inspecting' || phase === 'processing');

  const errorCopy: Record<PdfErrorCode, string> = {
    WRONG_PASSWORD: 'That password didn’t work. Check for typos and try again. Passwords are case-sensitive.',
    INVALID_PDF: 'This file couldn’t be read as a valid PDF. It may be damaged or use an unsupported format.',
    UNSUPPORTED_ENCRYPTION: 'This PDF uses unsupported encryption or DRM. Standard password-protected PDFs work best.',
    OUT_OF_MEMORY: 'This PDF needs more memory than your browser can provide. Close other tabs or try a desktop browser.',
    WASM_LOAD_FAILED: 'The secure PDF engine couldn’t load. Check your connection, then reload and try again.',
    PROCESSING_FAILED: 'Something went wrong while processing this PDF. Your original file is unchanged. Please try again.',
  };

  onMount(() => {
    if (!window.Worker || !window.WebAssembly) phase = 'unsupported';
  });

  onDestroy(() => {
    stopWorker();
    phase = 'idle';
    releaseDownload();
  });

  function releaseDownload() {
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    downloadUrl = '';
  }

  function stopWorker() {
    operationId += 1;
    const reject = activeReject;
    activeWorker?.terminate();
    activeWorker = null;
    activeReject = null;
    reject?.(new Error('PDF operation cancelled'));
  }

  async function focusPrimaryAction() {
    await tick();
    primaryAction?.focus();
  }

  function reset(restoreFocus = true) {
    stopWorker();
    releaseDownload();
    file = null;
    password = '';
    showPassword = false;
    capsLockOn = false;
    isDragging = false;
    errorMessage = '';
    outputName = '';
    outputSize = 0;
    pageCount = null;
    hasWarnings = false;
    phase = 'idle';
    if (fileInput) fileInput.value = '';
    if (restoreFocus) void focusPrimaryAction();
  }

  function chooseFile() {
    if (!isBusy) fileInput?.click();
  }

  function onFileChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const selected = input.files?.[0];
    if (selected) void selectFile(selected);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    isDragging = false;
    if (isBusy) return;

    const droppedFiles = event.dataTransfer?.files;
    if (!droppedFiles?.length) return;
    if (droppedFiles.length > 1) {
      reset();
      errorMessage = 'Please choose one PDF at a time.';
      phase = 'error';
      return;
    }

    void selectFile(droppedFiles[0]);
  }

  async function selectFile(selected: File) {
    reset(false);

    if (selected.size === 0) {
      errorMessage = 'This file is empty. Choose a valid PDF.';
      phase = 'error';
      await focusPrimaryAction();
      return;
    }

    // File names and browser MIME hints are not proof of PDF validity.
    // QPDF validates the actual bytes, including extensionless documents.
    file = selected;
    phase = 'inspecting';
    await focusPrimaryAction();

    try {
      const response = await runWorker({ action: 'inspect', file: selected });
      if (response.kind === 'error') {
        errorMessage = errorCopy[response.error];
        phase = 'error';
        await focusPrimaryAction();
        return;
      }
      if (response.kind !== 'inspection') return;

      if (!response.inspection.encrypted) {
        phase = 'unencrypted';
        await focusPrimaryAction();
      } else if (response.inspection.needsPassword) {
        phase = 'password';
        await tick();
        passwordInput?.focus();
      } else {
        phase = 'ready';
        await focusPrimaryAction();
      }
    } catch {
      if (phase === 'inspecting') {
        errorMessage = errorCopy.PROCESSING_FAILED;
        phase = 'error';
        await focusPrimaryAction();
      }
    }
  }

  async function unlockPdf(event?: SubmitEvent) {
    event?.preventDefault();
    if (!file || isBusy || (phase === 'password' && !password)) return;

    const currentFile = file;
    const currentPassword = password;
    phase = 'processing';
    errorMessage = '';
    password = '';
    await focusPrimaryAction();

    try {
      const response = await runWorker({
        action: 'decrypt',
        file: currentFile,
        password: currentPassword,
      });

      if (response.kind === 'error') {
        errorMessage = errorCopy[response.error];
        phase = response.error === 'WRONG_PASSWORD' ? 'password' : 'error';
        if (phase === 'password') {
          await tick();
          passwordInput?.focus();
        } else {
          await focusPrimaryAction();
        }
        return;
      }
      if (response.kind !== 'success') return;

      releaseDownload();
      const blob = new Blob([response.bytes as BlobPart], { type: 'application/pdf' });
      downloadUrl = URL.createObjectURL(blob);
      outputName = unlockedFileName(currentFile.name);
      outputSize = blob.size;
      pageCount = response.pageCount;
      hasWarnings = response.hasWarnings;
      phase = 'success';
      await focusPrimaryAction();
    } catch {
      if (phase === 'processing') {
        errorMessage = errorCopy.PROCESSING_FAILED;
        phase = 'error';
        await focusPrimaryAction();
      }
    }
  }

  function runWorker(request: WorkerRequest): Promise<WorkerResponse> {
    stopWorker();
    const id = operationId;

    const worker = new Worker(new URL('../workers/pdf.worker.ts', import.meta.url), {
      type: 'module',
    });
    activeWorker = worker;

    return new Promise<WorkerResponse>((resolve, reject) => {
      activeReject = reject;
      worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (id === operationId) resolve(data);
      };
      worker.onerror = () => {
        if (id === operationId) reject(new Error('PDF worker failed'));
      };
      worker.postMessage(request);
    }).finally(() => {
      worker.terminate();
      if (id === operationId) {
        activeWorker = null;
        activeReject = null;
      }
    });
  }

  function updateCapsLock(event: KeyboardEvent) {
    capsLockOn = event.getModifierState('CapsLock');
  }
</script>

<div class="tool-shell" id="remover">
  <div class="tool-heading">
    <div>
      <span class="tool-kicker">PRIVATE PDF TOOL</span>
      <h2>Unlock your PDF</h2>
    </div>
    <span class="local-badge"><span></span> On-device</span>
  </div>

  <div class="tool-body">
    {#if phase === 'idle' || (phase === 'error' && !file)}
      <div
        class:dragging={isDragging}
        class="dropzone"
        role="region"
        aria-label="PDF file drop area"
        ondragenter={(event) => { event.preventDefault(); isDragging = true; }}
        ondragover={(event) => { event.preventDefault(); isDragging = true; }}
        ondragleave={(event) => { event.preventDefault(); isDragging = false; }}
        ondrop={onDrop}
      >
        <input
          bind:this={fileInput}
          class="visually-hidden"
          id="pdf-upload"
          type="file"
          tabindex="-1"
          aria-label="Choose a PDF file"
          accept="application/pdf,.pdf"
          onchange={onFileChange}
        />
        <div class="upload-icon"><FileUp size={28} strokeWidth={1.8} /></div>
        <h3>Drop your protected PDF here</h3>
        <p>or select one from your device</p>
        <button bind:this={primaryAction} class="button button-primary choose-button" type="button" onclick={chooseFile}>
          Choose PDF <ArrowRight size={17} />
        </button>
        <span class="drop-note">One PDF at a time · No size limit beyond your device</span>
        {#if phase === 'error' && errorMessage}
          <div class="inline-alert validation-alert" role="alert">
            <CircleAlert size={18} /><span>{errorMessage}</span>
          </div>
        {/if}
      </div>
    {:else if phase === 'unsupported'}
      <div class="state-panel">
        <div class="state-icon error-icon"><CircleAlert size={30} /></div>
        <h3>Your browser isn’t supported</h3>
        <p>Use a current version of Chrome, Edge, Firefox, or Safari with WebAssembly enabled.</p>
      </div>
    {:else if file}
      <div class="file-row">
        <div class="file-icon"><FileText size={24} /></div>
        <div class="file-details">
          <strong title={file.name}>{file.name}</strong>
          <span>{formatFileSize(file.size)} · PDF</span>
        </div>
        {#if !isBusy}
          <button class="icon-button" type="button" aria-label="Choose a different PDF" onclick={() => reset()}>
            <X size={19} />
          </button>
        {/if}
      </div>

      {#if phase === 'inspecting' || phase === 'processing'}
        <div class="state-panel loading-panel" aria-live="polite">
          <div class="state-icon loading-icon"><LoaderCircle class="spin" size={31} /></div>
          <h3>{phase === 'inspecting' ? 'Checking your PDF…' : 'Removing the password…'}</h3>
          <p>
            {phase === 'inspecting'
              ? 'Loading the private PDF engine and checking encryption.'
              : 'Decrypting and verifying your new PDF. Large files may take a moment.'}
          </p>
          <div class="progress-track"><span></span></div>
          <button bind:this={primaryAction} class="button button-secondary" type="button" onclick={() => reset()}>
            <X size={17} /> Cancel
          </button>
        </div>
      {:else if phase === 'password'}
        <form class="password-form" onsubmit={unlockPdf}>
          <div class="protection-note">
            <Lock size={18} />
            <div><strong>This PDF needs a password</strong><span>Enter either its user or owner password.</span></div>
          </div>

          <label for="pdf-password">Current PDF password</label>
          <div class="password-field">
            <input
              bind:this={passwordInput}
              id="pdf-password"
              type={showPassword ? 'text' : 'password'}
              bind:value={password}
              placeholder="Enter password"
              autocomplete="current-password"
              autocapitalize="off"
              spellcheck="false"
              onkeydown={updateCapsLock}
              onkeyup={updateCapsLock}
              aria-describedby="password-hint"
            />
            <button
              class="icon-button"
              type="button"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              onclick={() => showPassword = !showPassword}
            >
              {#if showPassword}<EyeOff size={19} />{:else}<Eye size={19} />{/if}
            </button>
          </div>
          <div class="password-meta" id="password-hint">
            <span>Case-sensitive · Never transmitted</span>
            {#if capsLockOn}<span class="caps-warning">Caps Lock is on</span>{/if}
          </div>

          {#if errorMessage}
            <div class="inline-alert" role="alert"><CircleAlert size={18} /><span>{errorMessage}</span></div>
          {/if}

          <button class="button button-primary action-button" type="submit" disabled={!password}>
            <Unlock size={18} /> Remove password <ArrowRight size={17} />
          </button>
        </form>
      {:else if phase === 'ready'}
        <div class="password-form">
          <div class="protection-note success-note">
            <Unlock size={19} />
            <div><strong>No open password needed</strong><span>This PDF has usage restrictions that can be removed directly.</span></div>
          </div>
          <button bind:this={primaryAction} class="button button-primary action-button" type="button" onclick={() => unlockPdf()}>
            <Unlock size={18} /> Remove restrictions <ArrowRight size={17} />
          </button>
        </div>
      {:else if phase === 'unencrypted'}
        <div class="state-panel">
          <div class="state-icon"><FileCheck2 size={30} /></div>
          <h3>This PDF is already password-free</h3>
          <p>There’s no encryption to remove, so you don’t need a new copy.</p>
          <button bind:this={primaryAction} class="button button-secondary" type="button" onclick={() => reset()}>
            <RotateCcw size={17} /> Choose another PDF
          </button>
        </div>
      {:else if phase === 'error'}
        <div class="state-panel">
          <div class="state-icon error-icon"><CircleAlert size={30} /></div>
          <h3>We couldn’t unlock this PDF</h3>
          <p role="alert">{errorMessage}</p>
          <button bind:this={primaryAction} class="button button-secondary" type="button" onclick={() => reset()}>
            <RotateCcw size={17} /> Try another PDF
          </button>
        </div>
      {:else if phase === 'success'}
        <div class="state-panel success-panel" aria-live="polite">
          <div class="success-check"><Check size={30} strokeWidth={2.4} /></div>
          <span class="success-eyebrow">PASSWORD REMOVED</span>
          <h3>Your unlocked PDF is ready</h3>
          <p>The original stays untouched. Download your new password-free copy.</p>

          <div class="output-file">
            <FileCheck2 size={21} />
            <div><strong title={outputName}>{outputName}</strong><span>{formatFileSize(outputSize)} · {pageCountLabel(pageCount)}</span></div>
          </div>

          {#if hasWarnings}
            <div class="inline-alert warning-alert"><CircleAlert size={18} /><span>Minor source-file issues were repaired. Check the downloaded PDF before sharing it.</span></div>
          {/if}

          <a bind:this={primaryAction} class="button button-primary action-button" href={downloadUrl} download={outputName}>
            <Download size={18} /> Download unlocked PDF
          </a>
          <button class="text-button" type="button" onclick={() => reset()}>
            <RotateCcw size={15} /> Unlock another PDF
          </button>
        </div>
      {/if}
    {/if}
  </div>

  <div class="tool-footer">
    <ShieldCheck size={17} />
    <span>Your file and password never leave your browser.</span>
  </div>
</div>

<style>
  .tool-shell {
    overflow: hidden;
    background: var(--surface);
    border: 1px solid var(--line-strong);
    border-radius: 24px;
    box-shadow: 0 24px 70px rgb(23 63 53 / 10%), 0 3px 8px rgb(23 63 53 / 4%);
  }

  .tool-heading { display: flex; align-items: center; justify-content: space-between; padding: 25px 28px 20px; }
  .tool-kicker { display: block; margin-bottom: 5px; color: var(--muted); font-family: var(--mono); font-size: 10px; font-weight: 600; letter-spacing: .12em; }
  .tool-heading h2 { margin: 0; font-size: 22px; letter-spacing: -.035em; }
  .local-badge { display: inline-flex; align-items: center; gap: 7px; padding: 7px 10px; color: var(--green-dark); background: var(--green-pale); border: 1px solid var(--green-line); border-radius: 999px; font-size: 11px; font-weight: 700; }
  .local-badge span { width: 6px; height: 6px; background: var(--green); border-radius: 50%; box-shadow: 0 0 0 3px rgb(55 122 88 / 12%); }
  .tool-body { min-height: 380px; padding: 0 28px 28px; }

  .dropzone { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 348px; padding: 30px 20px; text-align: center; background: var(--surface-soft); border: 1.5px dashed var(--line-dashed); border-radius: 17px; transition: border-color .2s, background .2s, transform .2s; }
  .dropzone.dragging { background: var(--green-pale); border-color: var(--green); transform: scale(.99); }
  .upload-icon { display: grid; place-items: center; width: 62px; height: 62px; margin-bottom: 18px; color: var(--green-dark); background: var(--green-pale); border: 1px solid var(--green-line); border-radius: 18px; }
  .dropzone h3, .state-panel h3 { margin: 0 0 8px; font-size: 18px; line-height: 1.35; letter-spacing: -.025em; }
  .dropzone p, .state-panel > p { max-width: 340px; margin: 0; color: var(--muted); font-size: 13px; line-height: 1.65; }
  .choose-button { margin: 22px 0 16px; }
  .drop-note { color: var(--muted-light); font-size: 10px; }
  .validation-alert { width: min(100%, 340px); margin-top: 14px; }

  .file-row { display: flex; align-items: center; gap: 12px; padding: 13px 14px; border: 1px solid var(--line); border-radius: 13px; }
  .file-icon { display: grid; flex: 0 0 auto; place-items: center; width: 42px; height: 42px; color: var(--green-dark); background: var(--green-pale); border-radius: 10px; }
  .file-details { min-width: 0; flex: 1; }
  .file-details strong { display: block; overflow: hidden; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
  .file-details span { display: block; margin-top: 3px; color: var(--muted); font-size: 10px; }
  .icon-button { display: inline-grid; flex: 0 0 auto; place-items: center; width: 34px; height: 34px; padding: 0; color: var(--muted); background: transparent; border: 0; border-radius: 8px; cursor: pointer; transition: color .15s, background .15s; }
  .icon-button:hover { color: var(--ink); background: var(--surface-soft); }

  .password-form { padding-top: 22px; }
  .protection-note { display: flex; align-items: flex-start; gap: 11px; padding: 13px; color: var(--amber-dark); background: var(--amber-pale); border: 1px solid var(--amber-line); border-radius: 11px; }
  .protection-note :global(svg) { flex: 0 0 auto; margin-top: 1px; }
  .protection-note strong, .protection-note span { display: block; }
  .protection-note strong { font-size: 12px; }
  .protection-note span { margin-top: 3px; color: var(--muted); font-size: 10px; line-height: 1.5; }
  .success-note { color: var(--green-dark); background: var(--green-pale); border-color: var(--green-line); }
  .password-form > label { display: block; margin: 20px 0 7px; font-size: 11px; font-weight: 700; }
  .password-field { display: flex; align-items: center; border: 1px solid var(--line-strong); border-radius: 10px; transition: border-color .15s, box-shadow .15s; }
  .password-field:focus-within { border-color: var(--green); box-shadow: 0 0 0 3px rgb(55 122 88 / 10%); }
  .password-field input { width: 100%; min-width: 0; padding: 12px 13px; color: var(--ink); background: transparent; border: 0; outline: 0; font: inherit; font-size: 13px; }
  .password-field input::placeholder { color: var(--muted-light); }
  .password-field .icon-button { margin-right: 4px; }
  .password-meta { display: flex; justify-content: space-between; gap: 8px; margin-top: 7px; color: var(--muted-light); font-size: 9px; }
  .caps-warning { color: var(--amber-dark); font-weight: 700; }
  .action-button { width: 100%; margin-top: 20px; }

  .state-panel { display: flex; flex-direction: column; align-items: center; padding: 32px 6px 8px; text-align: center; }
  .state-icon { display: grid; place-items: center; width: 58px; height: 58px; margin-bottom: 16px; color: var(--green-dark); background: var(--green-pale); border-radius: 17px; }
  .error-icon { color: var(--red); background: var(--red-pale); }
  .state-panel .button-secondary { margin-top: 22px; }
  .loading-panel { min-height: 270px; justify-content: center; }
  .progress-track { overflow: hidden; width: min(240px, 80%); height: 4px; margin-top: 24px; background: var(--line); border-radius: 99px; }
  .progress-track span { display: block; width: 40%; height: 100%; background: var(--green); border-radius: inherit; animation: progress 1.4s ease-in-out infinite; }

  .inline-alert { display: flex; align-items: flex-start; gap: 8px; margin-top: 13px; padding: 10px 11px; color: var(--red); background: var(--red-pale); border-radius: 9px; font-size: 10px; line-height: 1.5; text-align: left; }
  .inline-alert :global(svg) { flex: 0 0 auto; margin-top: 1px; }
  .warning-alert { width: 100%; color: var(--amber-dark); background: var(--amber-pale); }

  .success-panel { padding-top: 25px; }
  .success-check { display: grid; place-items: center; width: 60px; height: 60px; margin-bottom: 13px; color: var(--green-dark); background: var(--lime); border-radius: 50%; box-shadow: 0 0 0 8px var(--green-pale); }
  .success-eyebrow { margin-bottom: 7px; color: var(--green); font-family: var(--mono); font-size: 9px; font-weight: 700; letter-spacing: .12em; }
  .output-file { display: flex; align-items: center; gap: 10px; width: 100%; margin-top: 20px; padding: 12px; color: var(--green-dark); background: var(--surface-soft); border: 1px solid var(--line); border-radius: 11px; text-align: left; }
  .output-file > :global(svg) { flex: 0 0 auto; }
  .output-file div { min-width: 0; }
  .output-file strong, .output-file span { display: block; }
  .output-file strong { overflow: hidden; color: var(--ink); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
  .output-file span { margin-top: 3px; color: var(--muted); font-size: 9px; }
  .text-button { display: inline-flex; align-items: center; gap: 6px; margin-top: 15px; padding: 4px; color: var(--muted); background: none; border: 0; font: inherit; font-size: 10px; font-weight: 600; cursor: pointer; }
  .text-button:hover { color: var(--ink); }

  .tool-footer { display: flex; align-items: center; justify-content: center; gap: 7px; padding: 15px 20px; color: var(--green-dark); background: var(--green-pale); border-top: 1px solid var(--green-line); font-size: 10px; font-weight: 600; }
  .visually-hidden { position: absolute; overflow: hidden; width: 1px; height: 1px; padding: 0; white-space: nowrap; border: 0; clip: rect(0 0 0 0); clip-path: inset(50%); }

  @keyframes progress { 0% { transform: translateX(-110%); } 100% { transform: translateX(360%); } }
  @media (max-width: 560px) {
    .tool-shell { border-radius: 19px; }
    .tool-heading { padding: 21px 19px 17px; }
    .tool-body { min-height: 365px; padding: 0 18px 20px; }
    .dropzone { min-height: 340px; padding-inline: 14px; }
    .tool-footer { font-size: 9px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .dropzone { transition: none; }
    .progress-track span { width: 70%; animation: none; }
  }
</style>
