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
  await page.evaluate(() => { window.preview.dispose(); window.creation = window.inkTest.plugin.create(window.inkTest.context); });
  await dialog.waitFor({ timeout: 15000 });
  await dialog.getByRole('button', { name: 'More tools' }).click();
  await dialog.getByRole('button', { name: 'Mermaid diagram' }).click();
  const mermaid = page.getByRole('dialog', { name: 'Mermaid diagram' });
  await mermaid.getByRole('textbox', { name: 'Mermaid source' }).fill('flowchart LR\nA-->B');
  await mermaid.getByRole('button', { name: 'Render Mermaid' }).click();
  await mermaid.waitFor({ state: 'detached' });
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  assert.equal((await page.evaluate(() => window.creation)).status, 'created');
  assert.match(await page.evaluate(() => window.inkTest.getContent()), /flowchart LR/);
  const svgStatus = await page.evaluate(async () => { const handle = window.inkTest.plugin.mountPreview(document.getElementById('preview'), window.inkTest.context, 'occ'); window.preview = handle; return handle.ready; });
  assert.equal(svgStatus.status, 'ready');
  const previewImage = page.locator('#preview img');
  await previewImage.evaluate(image => image.decode());
  assert.ok(await previewImage.evaluate(image => image.naturalWidth > 0));
  await page.evaluate(() => { window.preview.dispose(); window.inkTest.plugin.dispose(); });
  // Formula preview, in a secure context (localhost) as Web Crypto requires; the route serves the page without network.
  // Keyboard focus on a symbol highlights its stroke; an alternative corrects it.
  const formulaPage = await browser.newPage({ viewport: { width: 900, height: 700 } });
  formulaPage.on('pageerror', error => errors.push(error.message));
  await formulaPage.route('http://localhost/**', route => route.fulfill({ contentType: 'text/html', body: '<div id="editor"></div><div id="preview"></div>' }));
  await formulaPage.goto('http://localhost/');
  assert.equal(await formulaPage.evaluate(() => isSecureContext), true);
  await formulaPage.addStyleTag({ path: 'styles.css' });
  await formulaPage.addScriptTag({ content: bundle.outputFiles[0].text });
  await formulaPage.evaluate(async () => {
    const read = await window.inkTest.formula.plugin.readFormula(window.inkTest.formula.context, 'occ');
    if (read.status !== 'ready') throw new Error(JSON.stringify(read));
    await read.session.mount(document.getElementById('preview')).ready;
  });
  const formula = formulaPage.locator('#preview');
  assert.equal(await formula.locator('.inkcommons-formula-stroke').count(), 4);
  assert.equal(await formula.locator('code').textContent(), '1 + 1');
  await formulaPage.getByRole('button', { name: 'Symbol 3: 1' }).focus(); await formulaPage.keyboard.press('Enter');
  assert.equal(await formula.locator('.inkcommons-formula-highlight').getAttribute('data-trace'), '3');
  assert.ok((await formula.locator('.inkcommons-formula-highlight').boundingBox()).width > 0);
  await formulaPage.getByRole('button', { name: 'Replace 1 with 7' }).click();
  assert.equal(await formula.locator('code').textContent(), '1 + 7');
  await formulaPage.getByRole('button', { name: 'Undo correction' }).click();
  assert.equal(await formula.locator('code').textContent(), '1 + 1');
  // Ink to symbol: hovering the last stroke marks its symbol; the arrow keys do the same.
  // The target is transparent, so Playwright does not count it as visible.
  await formula.locator('.inkcommons-formula-target[data-symbol="2"]').hover({ force: true });
  assert.match(await formulaPage.getByRole('button', { name: 'Symbol 3: 1' }).getAttribute('class'), /is-linked/);
  await formula.locator('svg.inkcommons-formula-ink').focus(); await formulaPage.keyboard.press('ArrowRight'); await formulaPage.keyboard.press('ArrowRight');
  assert.equal(await formula.locator('.inkcommons-formula-hint').textContent(), 'Stroke 2 of 4: +');
  await formulaPage.keyboard.press('Enter');
  assert.equal(await formulaPage.getByRole('button', { name: 'Symbol 2: +' }).getAttribute('aria-pressed'), 'true');
  await formulaPage.evaluate(() => window.inkTest.formula.plugin.dispose());

  // Region selection: a loop drawn with the pointer, then the keyboard, then reading the selection.
  const selection = formulaPage.locator('#editor');
  await formulaPage.evaluate(() => { window.selection = window.inkTest.formula.rendered.selectFormulaStrokes(document.getElementById('editor'), window.inkTest.formula.context, 'occ'); });
  const drawing = selection.locator('svg.inkcommons-formula-ink'); await drawing.waitFor();
  const area = await drawing.boundingBox(); assert.ok(area);
  await formulaPage.mouse.move(area.x + 2, area.y + 2); await formulaPage.mouse.down();
  for (const [x, y] of [[area.width - 2, 2], [area.width - 2, area.height - 2], [2, area.height - 2], [2, 4]]) await formulaPage.mouse.move(area.x + x, area.y + y, { steps: 4 });
  await formulaPage.mouse.up();
  assert.equal(await selection.locator('.inkcommons-formula-status').textContent(), '4 strokes selected.');
  await formulaPage.keyboard.press('End'); await formulaPage.keyboard.press('Space');
  assert.equal(await selection.locator('.inkcommons-formula-status').textContent(), '3 strokes selected.');
  await formulaPage.keyboard.press('Space'); await formulaPage.keyboard.press('Enter');
  const chosen = await formulaPage.evaluate(() => window.selection);
  assert.deepEqual([chosen.status, chosen.strokes], ['selected', [0, 1, 2, 3]]); assert.equal(typeof chosen.revision, 'string');
  assert.equal(await selection.locator('.inkcommons-formula-select').count(), 0);

  // Rendered symbol to ink, with the browser's own MathML rendering, also after a correction.
  await formulaPage.evaluate(async () => {
    const read = await window.inkTest.formula.rendered.readFormula(window.inkTest.formula.context, 'occ', { strokes: window.selection.strokes, revision: window.selection.revision });
    if (read.status !== 'ready') throw new Error(JSON.stringify(read));
    await read.session.mount(document.getElementById('preview')).ready;
  });
  await formula.locator('.inkcommons-formula-rendering [data-symbol="2"]').hover();
  assert.equal(await formula.locator('.inkcommons-formula-hover').getAttribute('data-trace'), '3');
  assert.ok((await formula.locator('.inkcommons-formula-hover').boundingBox()).width > 0);
  await formula.locator('.inkcommons-formula-rendering [data-symbol="2"]').click();
  await formulaPage.getByRole('button', { name: 'Replace 1 with 7' }).click();
  await formula.locator('.inkcommons-formula-rendering mn[data-symbol="2"]', { hasText: '7' }).waitFor();
  await formula.locator('.inkcommons-formula-rendering [data-symbol="1"]').hover();
  assert.deepEqual(await formula.locator('.inkcommons-formula-hover').evaluateAll(paths => paths.map(p => p.getAttribute('data-trace'))), ['1', '2']);
  await formulaPage.evaluate(() => window.inkTest.formula.rendered.dispose());
  assert.deepEqual(errors, []);
  console.log('Shared editor, opaque token, host creation, reference insertion, preview, formula preview, stroke selection and symbol linking: OK');
} finally { await browser.close(); }
