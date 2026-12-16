import { build } from 'esbuild';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const bundle = await build({
  entryPoints: ['dist/typing.js'],
  bundle: true,
  format: 'iife',
  globalName: 'ink',
  write: false,
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => errors.push(r.url()));
  page.setDefaultTimeout(5000);
  await page.setContent(`<main><div class="ProseMirror" contenteditable><p>École <code>code</code> <a href="#">lien</a></p><p>Le mot.</p></div></main>
    <aside><div class="cm-content" contenteditable><div class="cm-line HyperMD-frontmatter">Title</div><div class="cm-line"><span class="cm-hmd-internal-link">Link</span> Paris</div></div></aside>`);
  await page.addStyleTag({ path: 'typing.css' });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => {
    const root = (window.root = document.querySelector('.ProseMirror'));
    window.options = ink.typingOptions({
      enabled: 'true',
      speed: 0,
      hand: 'invalid',
    });
    window.view = ink.mountCursiveTyping(root, ':scope > p', options);
    window.words = () =>
      Array.from(CSS.highlights.get('inkcommons-cursive') ?? [], (r) =>
        r.toString(),
      );
    window.alpha = () => {
      const c = document.querySelector('main canvas:last-of-type');
      return c
        .getContext('2d')
        .getImageData(0, 0, c.width, c.height)
        .data.reduce((n, x, i) => n + (i % 4 === 3 ? x : 0), 0);
    };
  });
  assert.equal(await page.locator('canvas').count(), 0);
  assert.deepEqual(await page.evaluate(() => options), {
    accents: 'lift',
    dots: 'lift',
    tBars: 'lift',
    enabled: false,
    speed: 1,
    animate: true,
    hand: 'connected',
    left: false,
    pen: false,
    links: false,
    elements: {
      paragraphs: true, lists: true, tasks: true, quotes: true,
      headings: true, tables: true, callouts: true, footnotes: true,
    },
    ornateCapitals: 'sentence',
  });
  await page.evaluate(() => {
    options = { ...options, enabled: true, speed: 0.25, pen: true };
    view.configure(options);
    window.other = ink.mountCursiveTyping(
      document.querySelector('.cm-content'),
      ':scope > .cm-line',
      options,
    );
  });
  await page.waitForFunction(() => words().length === 5);
  assert.deepEqual(await page.evaluate(() => words().sort()), [
    '.',
    'Le',
    'Paris',
    'mot',
    'École',
  ]);
  // A rendered link is opt-in. The original anchor receives the click.
  await page.evaluate(() => {
    const link = root.querySelector('a');
    link.addEventListener('click', event => {
      event.preventDefault();
      window.followed = event.target === link;
    });
    view.configure({ ...options, links: true });
  });
  await page.waitForFunction(() => words().includes('lien'));
  await page.locator('a').click();
  assert.ok(await page.evaluate(() => window.followed));
  await page.evaluate(() => view.configure(options));
  await page.waitForFunction(() => !words().includes('lien'));
  await page.locator('p').last().click();
  await page.keyboard.press('End');
  await page.keyboard.type('Z');
  await page.waitForFunction(() => words().includes('Z') && alpha() > 0);
  const pen = page.locator('main .inkcommons-pen');
  assert.ok(await pen.isVisible());
  const early = await pen.boundingBox();
  await page.waitForTimeout(120);
  assert.notDeepEqual(await pen.boundingBox(), early);
  const partial = await page.evaluate(() => alpha());
  await page.waitForTimeout(1100);
  assert.ok((await page.evaluate(() => alpha())) > partial);
  assert.equal(await page.locator('p').last().textContent(), 'Le mot.Z');
  await page.evaluate(() => view.configure({ ...options, left: true }));
  await page.waitForFunction(() =>
    document.querySelector('main .inkcommons-pen.is-left'),
  );
  assert.ok((await pen.boundingBox()).x < early.x);
  await page.keyboard.press('Control+z');
  assert.equal(await page.locator('p').last().textContent(), 'Le mot.');
  // A deferred dot stays absent after the body of the i is complete.
  await page.evaluate(() =>
    view.configure({ ...options, dots: 'word', speed: 1 }),
  );
  await page.waitForTimeout(100);
  await page.keyboard.type('i');
  await page.waitForFunction(() => words().includes('i'));
  await page.waitForTimeout(360);
  const stem = await page.evaluate(() => alpha());
  await page.waitForTimeout(520);
  assert.ok((await page.evaluate(() => alpha())) > stem);
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => !words().includes('i'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.type(' A');
  await page.waitForFunction(() => words().includes('A'));
  const complete = await page.evaluate(() => alpha());
  assert.ok(complete > 0);
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => alpha()), complete);
  await page.evaluate(() =>
    root.dispatchEvent(new CompositionEvent('compositionstart')),
  );
  assert.deepEqual(await page.evaluate(() => words()), ['Paris']);
  await page.evaluate(() =>
    root.dispatchEvent(new CompositionEvent('compositionend')),
  );
  await page.waitForFunction(() => words().includes('A'));
  // Compare the actual ink at the start of the word, not the width
  // of the backing canvas, which must grow to fit the appended letters.
  for (const hand of await page.evaluate(() => ink.hands)) {
    await page.evaluate((hand) => {
      root.lastElementChild.textContent = 'La';
      view.configure({ ...options, hand, animate: false });
    }, hand);
    await page.waitForFunction(() => words().includes('La'));
    const prefix = () =>
      page.evaluate(() => {
        const c = document.querySelector('main canvas:last-of-type');
        const box = c.getBoundingClientRect();
        const ink = c.getContext('2d').getImageData(0, 0, 14, c.height);
        return [box.x, box.y, ...ink.data.filter((_, i) => i % 4 === 3)];
      });
    const first = await prefix();
    assert.ok(first.slice(2).some(Boolean));
    await page.keyboard.press('Control+End');
    await page.keyboard.type('plume');
    await page.waitForFunction(() => words().includes('Laplume'));
    assert.deepEqual(await prefix(), first, hand);
  }
  await page.evaluate(() => {
    root.lastElementChild.textContent = '2 lauréats d’une bourse de 2500 € · 3,50 × 20 % = 0,70 € ☃';
  });
  await page.waitForFunction(() => words().includes('2500'));
  const painted = await page.evaluate(() => words());
  for (const token of ['2', '2500', '€', '3,50', '×', '20', '%', '=', '0,70'])
    assert.ok(painted.includes(token), token);
  assert.ok(!painted.includes('☃'));
  await page.evaluate(() => view.configure(ink.defaults));
  assert.deepEqual(await page.evaluate(() => words()), ['Paris']);
  await page.evaluate(() => {
    view.dispose();
    other.dispose();
  });
  assert.equal(await page.locator('.inkcommons-typing-layer').count(), 0);
  assert.deepEqual(await page.evaluate(() => words()), []);
  assert.deepEqual(errors, []);
  console.log(
    'Cursive typing, exclusions, opt-out, motion, undo, IME and shared window cleanup passed.',
  );
} finally {
  await browser.close();
}
