# PDF Password Remover

A private, browser-only PDF password remover built with **Astro 7**, **Svelte 5**, **TypeScript**, and **QPDF 12.4.2 compiled to WebAssembly**.

**Production URL:** [https://shubhamtatvamasi.com/pdf-password-remover/](https://shubhamtatvamasi.com/pdf-password-remover/)

![PDF Password Remover](public/og-image.png)

## Why this approach

Removing encryption is not the same as rendering a PDF. The app runs QPDF's real `--decrypt` operation in a Web Worker, so it does not rasterize pages or rebuild them as images. Text, fonts, links, bookmarks, forms, and attachments remain document objects.

- No backend, upload endpoint, account, analytics, cookies, or third-party scripts
- No artificial file-size limit, daily quota, watermark, or sign-up
- Supports standard user/open passwords and owner passwords
- Restriction-only PDFs can be decrypted without entering a password
- Detects unencrypted and malformed files instead of creating misleading output
- Verifies the output and reports its actual page count before offering a download
- Fresh, cancellable worker per operation; the original file is never modified
- Content-based PDF validation, including extensionless files and generic MIME metadata
- Visible keyboard focus and focus restoration throughout asynchronous states

This is a **password remover, not a password cracker**. Use it only on files you own or are authorized to modify. Server-managed DRM and non-standard security handlers are not supported.

## Run locally

Use Node.js 24 (Node 22.23.4 or newer also satisfies Astro's requirement).

```sh
npm ci
npm run dev
```

Open the URL printed by Astro. The app is served below `/pdf-password-remover/` to match production.

## Verify

```sh
npm run check       # Astro, TypeScript, and Svelte diagnostics
npm test            # Unit + actual QPDF/WebAssembly integration tests
npm run build       # Static production build in dist/
npm run verify      # All three, same command used by deployment
```

Browser end-to-end tests use real AES-256 PDFs and the production build:

```sh
npx playwright install chromium
npm run build
npm run test:e2e
```

The tests cover wrong-password retry, user/owner passwords, restriction-only files, unencrypted and extensionless files, download naming, stalled-worker cancellation, keyboard order, focus restoration, browser errors, subpath assets, memory-error classification, upstream crafted-PDF security fixtures, and absence of external network requests.

## Project structure

```text
src/
  components/PdfPasswordRemover.svelte  # File selection and UI state machine
  lib/qpdf-core.ts                     # Inspection, decryption, verification, errors
  lib/pdf-types.ts                     # Worker message contracts
  lib/pdf-utils.ts                     # File names and display formatting
  workers/pdf.worker.ts                # Isolated QPDF + WORKERFS processing
  pages/index.astro                    # Static page and explanatory content
  layouts/BaseLayout.astro             # Metadata and self-hosted font
  styles/global.css                    # Responsive visual design
tests/
  qpdf-core.test.ts                    # Real encrypted-PDF integration tests
  e2e/unlock.spec.ts                   # Production browser workflow tests
.github/workflows/deploy.yml            # Verify, build, and deploy with GitHub Actions
```

### Processing flow

1. A `File` is structured-cloned into a dedicated module Web Worker. It is not sent over HTTP.
2. The worker lazily loads the same-origin QPDF WebAssembly asset.
3. Emscripten `WORKERFS` mounts the input read-only, avoiding an extra input copy.
4. QPDF `--is-encrypted` and `--requires-password` identify the protection state.
5. For an encrypted file, QPDF checks access and runs `--decrypt` into an in-memory output.
6. QPDF `--is-encrypted` confirms encryption is gone; `--show-npages` verifies the page tree and reads the page count. Decryption uses `--decode-level=none` to preserve streams and avoid unnecessary decoder work.
7. Only the resulting bytes return to the page. The worker is terminated and a temporary blob URL provides the download.

JavaScript cannot guarantee secure erasure of strings or WebAssembly memory. Terminating each worker releases its entire realm for garbage collection and avoids retaining the password for later operations. An unlocked download is no longer encrypted, so store and share it carefully.

## Deploy to GitHub Pages

The repository name and Astro base path are intentionally both **`pdf-password-remover`**.

1. Create `shubhamtatvamasi/pdf-password-remover` on GitHub and push this project to its `main` branch.
2. Open **Repository → Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. Run the **Deploy to GitHub Pages** workflow, or push to `main`.

The workflow uses the official `withastro/action@v6`, runs `npm run verify`, uploads `dist/`, and deploys with `actions/deploy-pages@v5`. Pull requests also run the complete Playwright and accessibility suite through the separate CI workflow. No secrets or environment variables are needed.

### Existing custom domain: important

This is a **project site below an existing user site**, not a new root-domain site:

```js
site: 'https://shubhamtatvamasi.com',
base: '/pdf-password-remover',
```

Keep the custom domain configured on the existing root/user-site repository. **Do not add a `CNAME` file or override the custom domain in this project repository.** GitHub Pages inherits the user site's custom domain for project sites and serves this one at `/pdf-password-remover/`.

If the repository is renamed, update `base`, the manifest paths, canonical URLs, and documentation together.

### Root sitemap declaration

Crawlers only honor robots files at the origin root (`/robots.txt`). Add this line to `public/robots.txt` in the existing root user-site repository:

```txt
Sitemap: https://shubhamtatvamasi.com/pdf-password-remover/sitemap-index.xml
```

The project-local `public/robots.txt` is included for completeness, but it does not substitute for that root-site entry.

## Technical decisions and sources

The evaluation compared pure JavaScript PDF libraries, PDF.js, server-side decryption, and QPDF WebAssembly. See [docs/RESEARCH.md](docs/RESEARCH.md) for the trade-offs and primary references.

## License

Application code is MIT licensed. QPDF, its WebAssembly wrapper, zlib, libjpeg-turbo, Manrope, and Lucide retain their own licenses. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and the production [license page](https://shubhamtatvamasi.com/pdf-password-remover/licenses/).
