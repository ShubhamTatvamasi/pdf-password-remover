import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import createModule from '@soulehshaikh99/qpdf-wasm';
import { createSamplePdf } from '../helpers/create-pdf.ts';

test('passes automated WCAG AA checks in idle, password, and success states', async ({ page }) => {
  await page.goto('/pdf-password-remover/');
  const idleResults = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(idleResults.violations).toEqual([]);

  const qpdf = await createModule();
  qpdf.FS.writeFile('/plain.pdf', createSamplePdf());
  expect(qpdf.callMain([
    '/plain.pdf', '--encrypt', '--user-password=test', '--owner-password=owner',
    '--bits=256', '--', '/locked.pdf',
  ])).toBe(0);

  await page.locator('#pdf-upload').setInputFiles({
    name: 'protected.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(qpdf.FS.readFile('/locked.pdf')),
  });
  await expect(page.getByText('This PDF needs a password')).toBeVisible({ timeout: 60_000 });

  const passwordResults = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(passwordResults.violations).toEqual([]);

  await page.getByLabel('Current PDF password').fill('test');
  await page.getByRole('button', { name: 'Remove password', exact: true }).click();
  await expect(page.getByText('Your unlocked PDF is ready')).toBeVisible({ timeout: 60_000 });
  const successResults = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(successResults.violations).toEqual([]);
});

test('keeps the hidden file input out of keyboard tab order', async ({ page }) => {
  await page.goto('/pdf-password-remover/');
  await page.getByRole('link', { name: 'Source', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Choose PDF', exact: true })).toBeFocused();
});

test('fits a narrow mobile viewport without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/pdf-password-remover/');
  const dimensions = await page.evaluate(() => ({
    contentWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(dimensions.contentWidth).toBe(dimensions.viewportWidth);
});
