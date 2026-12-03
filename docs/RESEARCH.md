# Technical research and decisions

## Requirements derived from the brief

- Astro for the static site, Svelte for the interactive tool
- GitHub Actions as both build and deployment source
- Public URL: `https://shubhamtatvamasi.com/pdf-password-remover/`
- Repository/app name chosen as `pdf-password-remover` for a clear search match and a stable URL
- Sensitive PDFs should not need to leave the user's device
- Correct password required; no cracking or brute force

## PDF engine evaluation

| Option | Finding | Decision |
| --- | --- | --- |
| `pdf-lib` | Excellent for structural editing, but encrypted input is not a supported decryption workflow. `ignoreEncryption` is not a safe way to produce a properly decrypted document. | Not used |
| PDF.js | Appropriate for rendering and text extraction. Returning source bytes or rendering pages does not provide a reliable encryption-removal workflow. Rasterizing would damage text, links, forms, and accessibility. | Not used |
| Backend QPDF | Straightforward and mature, but requires uploading confidential input and returning an unencrypted output over a server architecture. | Rejected on privacy grounds |
| QPDF WebAssembly | Runs the established `--decrypt` implementation locally and rewrites structure rather than page appearance. | Selected |
| `@neslinesli93/qpdf-wasm` | Widely used browser build, based on QPDF 12.2.0. | Superseded |
| `@arshad-shah/qpdf-wasm` | Attractive typed high-level API and small package, but a very new 0.1 release built on QPDF 12.2.0. | Not selected |
| `@soulehshaikh99/qpdf-wasm` | Maintained fork with QPDF 12.4.2, WORKERFS, TypeScript declarations, current toolchain, and a specific fix for C++ exception handling during password checks and damaged-file recovery. | Selected and pinned by lockfile |

The production WASM asset is approximately 3.1 MB before HTTP compression. It is intentionally lazy-loaded only after a user selects a PDF; it is not part of initial page JavaScript.

## QPDF behavior implemented

Primary documentation establishes these details:

- `--decrypt` writes output without encryption.
- `--password` accepts either the user or owner password for standard password-based security handlers.
- `--is-encrypted` uses special exit codes: 0 encrypted, 2 not encrypted.
- `--requires-password` uses special exit codes: 0 another password is required, 3 encrypted and accessible with the supplied password (including an empty user password).
- Normal successful exits are 0 and 3; 3 means warnings. Exit 2 normally means an error.
- QPDF transformations can structurally reorganize a file without changing page content.
- DRM and non-standard security handlers are outside the standard password workflow.
- Signed documents need special caution because rewrites can invalidate signatures.

The adapter reads the page tree with `--show-npages` when `--is-encrypted` exit 2 needs to distinguish an unencrypted PDF from an unreadable one. Decryption verifies access first, then confirms the output is unencrypted and its page tree is readable before exposing a download.

### Security review: QPDF 12.4.2 mitigation

QPDF's upcoming 12.4.3 release notes disclose two crafted-input issues affecting the current engine:

- GHSA-xx67-gh88-599v: a PNG predictor row-size overflow during optional stream decoding, fixed upstream in [42e2c965](https://github.com/qpdf/qpdf/commit/42e2c965d7d66220ae9d81c79acff5475f57baf3).
- GHSA-248r-xqc3-9538: memory exhaustion while checking or showing attacker-controlled linearization hint tables, fixed upstream in [1894bd5a](https://github.com/qpdf/qpdf/commit/1894bd5a3e12aafe1624d92b5eff9ad1ca6024ee).

This app does not need either optional operation. It uses `--decode-level=none` for every decryption, never invokes `--check`, `--check-linearization`, or `--show-linearization`, and validates output using `--is-encrypted` plus `--show-npages`. This removes the vulnerable command paths while also reducing CPU usage and preserving compressed streams. The upstream malicious regression fixtures are included in `tests/fixtures/security/` and exercised in the test suite. Upgrade to a patched WASM build when QPDF 12.4.3 is released, while retaining these narrower commands as defense in depth.

## Browser architecture

- **Worker:** QPDF performs synchronous native work. JavaScript `async` alone would not keep the UI responsive, so processing runs off the main thread.
- **WORKERFS:** mounts a `File`/`Blob` read-only without first copying the full input into WASM memory. Output uses MEMFS.
- **Isolation:** one fresh worker per operation terminates after completion. This bounds retained module state and prevents one document's filesystem from being reused for another.
- **Error handling:** raw CLI details stay inside the worker. The page receives a small safe error code and presents actionable copy.
- **Compatibility:** no pthreads or `SharedArrayBuffer`; GitHub Pages therefore needs no COOP/COEP headers. Current browsers with WebAssembly and Web Workers are sufficient.
- **Memory:** there is no arbitrary app quota. wasm32 and the device's available memory remain practical limits.

## GitHub Pages and custom domain

The target is a project site inherited beneath an existing custom domain. Astro needs both:

```js
site: 'https://shubhamtatvamasi.com'
base: '/pdf-password-remover'
```

A custom domain on the user/organization root site applies to project sites owned by that account. Adding another `CNAME` or custom-domain override to this project would target the root path and conflict with the requested URL.

The official Astro action uses the committed npm lockfile, runs the same verification command locally and in CI, uploads the static artifact, and deploys through GitHub Pages.

## Primary references

- QPDF command-line reference: https://qpdf.readthedocs.io/en/stable/cli.html
- QPDF encryption concepts: https://qpdf.readthedocs.io/en/stable/encryption.html
- QPDF WebAssembly package: https://github.com/soulehshaikh99/qpdf-wasm
- Astro GitHub Pages deployment: https://docs.astro.build/en/guides/deploy/github/
- Astro Svelte integration: https://docs.astro.build/en/guides/integrations-guide/svelte/
- GitHub custom domains across project sites: https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/about-custom-domains-and-github-pages
