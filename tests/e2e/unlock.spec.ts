import { expect, test } from '@playwright/test';
import createModule from '@soulehshaikh99/qpdf-wasm';
import { createSamplePdf } from '../helpers/create-pdf.ts';

async function encryptedPdf(userPassword: string, ownerPassword: string): Promise<Buffer> {
  const qpdf = await createModule();
  qpdf.FS.writeFile('/plain.pdf', createSamplePdf());
  const code = qpdf.callMain([
    '/plain.pdf', '--encrypt', `--user-password=${userPassword}`, `--owner-password=${ownerPassword}`,
    '--bits=256', '--print=none', '--', '/locked.pdf',
  ]);
  expect(code).toBe(0);
  return Buffer.from(qpdf.FS.readFile('/locked.pdf'));
}

test('unlocks a real AES-256 PDF in the production worker and retries a wrong password', async ({ page }) => {
  const errors: string[] = [];
  const externalRequests: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) externalRequests.push(request.url());
  });

  await page.goto('/pdf-password-remover/');
  await expect(page.getByRole('heading', { name: 'Remove the password. Keep the PDF.' })).toBeVisible();

  const locked = await encryptedPdf('correct horse', 'owner');
  await page.locator('#pdf-upload').setInputFiles({
    name: 'bank-statement.pdf', mimeType: 'application/pdf', buffer: locked,
  });

  await expect(page.getByText('This PDF needs a password')).toBeVisible({ timeout: 60_000 });
  await page.getByLabel('Current PDF password').fill('wrong');
  await page.getByRole('button', { name: 'Remove password', exact: true }).click();
  await expect(page.getByText('That password didn’t work.', { exact: false })).toBeVisible({ timeout: 60_000 });

  await page.getByLabel('Current PDF password').fill('correct horse');
  await page.getByRole('button', { name: 'Remove password', exact: true }).click();
  await expect(page.getByText('Your unlocked PDF is ready')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('1 page', { exact: false })).toBeVisible();

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download unlocked PDF' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('bank-statement-unlocked.pdf');
  expect(await download.failure()).toBeNull();

  expect(errors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('shows validation feedback for empty, non-PDF, and multi-file input', async ({ page }) => {
  await page.goto('/pdf-password-remover/');
  await page.locator('#pdf-upload').setInputFiles({
    name: 'empty.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(0),
  });
  await expect(page.getByRole('alert')).toHaveText('This file is empty. Choose a valid PDF.');

  await page.goto('/pdf-password-remover/');
  await page.locator('#pdf-upload').setInputFiles({
    name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not a PDF'),
  });
  await expect(page.getByRole('alert')).toHaveText('That doesn’t look like a PDF. Choose a file ending in .pdf.');

  await page.goto('/pdf-password-remover/');
  await page.locator('.dropzone').evaluate((dropzone) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['one'], 'one.pdf', { type: 'application/pdf' }));
    dataTransfer.items.add(new File(['two'], 'two.pdf', { type: 'application/pdf' }));
    dropzone.dispatchEvent(new DragEvent('drop', {
      dataTransfer, bubbles: true, cancelable: true,
    }));
  });
  await expect(page.getByRole('alert')).toHaveText('Please choose one PDF at a time.');
});

test('handles restriction-only and already unencrypted PDFs', async ({ page }) => {
  await page.goto('/pdf-password-remover/');
  const restricted = await encryptedPdf('', 'owner-only');
  await page.locator('#pdf-upload').setInputFiles({
    name: 'restricted.pdf', mimeType: 'application/pdf', buffer: restricted,
  });
  await expect(page.getByText('No open password needed')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Remove restrictions' }).click();
  await expect(page.getByText('Your unlocked PDF is ready')).toBeVisible({ timeout: 60_000 });

  await page.getByRole('button', { name: 'Unlock another PDF' }).click();
  await page.locator('#pdf-upload').setInputFiles({
    name: 'plain.pdf', mimeType: 'application/pdf', buffer: Buffer.from(createSamplePdf()),
  });
  await expect(page.getByText('This PDF is already password-free')).toBeVisible({ timeout: 60_000 });
});
