import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { preview } from 'vite';
const { chromium } = await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const server = await preview({ preview: { host: '127.0.0.1', port: 4179, strictPort: true } });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    const revoke = URL.revokeObjectURL;
    window.revoked = [];
    URL.revokeObjectURL = (url) => { window.revoked.push(url); revoke.call(URL, url); };
  });
  await page.goto('http://127.0.0.1:4179/?package-smoke');
  const previewBody = page.getByRole('region', { name: 'Содержимое файла' });
  await previewBody.getByRole('heading').first().waitFor({ timeout: 5000 });
  assert.equal(await page.getByRole('status').count(), 0);
  assert.deepEqual(await page.evaluate(() => window.revoked), []);
  await page.getByRole('button', { name: 'Закрыть' }).click();
  await page.waitForURL('http://127.0.0.1:4179/');
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
