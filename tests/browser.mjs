import { build } from 'esbuild';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const bundle = await build({ entryPoints: ['tests/browser-entry.ts'], bundle: true, platform: 'browser', format: 'iife', loader: { '.css': 'text', '.b64': 'text' }, write: false });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.setContent('<div id="editor"></div><div id="preview"></div>');
  await page.evaluate(() => { window.browserStorageReads = 0; Object.defineProperty(window, 'localStorage', { configurable: true, get() { window.browserStorageReads++; throw new Error('Unexpected browser storage'); } }); });
  await page.addStyleTag({ path: 'node_modules/@inkcommons/core/dist/styles.css' });
  await page.addStyleTag({ path: 'styles.css' });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => { window.creation = window.inkTest.plugin.create(window.inkTest.context); });
  const dialog = page.locator('dialog.draw-dialog'); await dialog.waitFor({ timeout: 15000 });
  const pressure = dialog.getByRole('button', { name: 'Pressure', exact: true });
  assert.equal(await pressure.getAttribute('aria-pressed'), 'false'); await pressure.click();
  assert.equal(await page.evaluate(() => window.inkTest.preferences.get('pwo.draw.pressure')), '1');
  const box = await dialog.locator('svg.draw-stage').boundingBox(); assert.ok(box);
  await page.mouse.move(box.x + 80, box.y + 100); await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 130, { steps: 5 }); await page.mouse.up();
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  const result = await page.evaluate(() => window.creation); assert.equal(result.status, 'created');
  assert.ok(await page.evaluate(() => window.inkTest.getContent().includes('<trace')));
  const status = await page.evaluate(async () => { const handle = window.inkTest.plugin.mountPreview(document.getElementById('preview'), window.inkTest.context, 'occ'); window.preview = handle; return handle.ready; });
  assert.equal(status.status, 'ready'); assert.ok(await page.locator('#preview svg path').count());
  assert.equal(await page.evaluate(() => window.browserStorageReads), 0); assert.deepEqual(errors, []);
  await page.evaluate(() => { window.preview.dispose(); window.inkTest.plugin.dispose(); });
  console.log('Shared editor, opaque token, host creation, reference insertion and preview: OK');
} finally { await browser.close(); }
