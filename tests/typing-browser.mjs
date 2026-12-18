import { readFileSync } from 'node:fs';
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
  // The highlight hides the native underline, so the link draws its own under the label.
  const linkStyle = () => page.evaluate(() => {
    const style = getComputedStyle(root.querySelector('a'));
    return [root.parentElement.classList.contains('inkcommons-type-links'), style.textDecorationLine, style.boxShadow.includes('inset')];
  });
  assert.deepEqual(await linkStyle(), [true, 'none', true]);
  await page.locator('a').click();
  assert.ok(await page.evaluate(() => window.followed));
  await page.evaluate(() => view.configure(options));
  await page.waitForFunction(() => !words().includes('lien'));
  assert.deepEqual(await linkStyle(), [false, 'underline', false]);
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
  await page.setViewportSize({ width: 920, height: 900 });
  await page.setContent(readFileSync('tests/fixtures/typing-live-preview.html', 'utf8'));
  await page.addStyleTag({ path: 'typing.css' });
  await page.evaluate(() => {
    window.root = document.querySelector('.cm-content');
    window.options = ink.typingOptions({ enabled: true, pen: true });
    // Model CodeMirror's spacing marks on editable text. Widgets cannot
    // be mapped to document positions or modified by this adapter.
    const align = metrics => {
      let changed = false;
      const active = new Set(metrics.map(({ range }) => range.startContainer.parentElement));
      for (const span of root.querySelectorAll('.inkcommons-word')) {
        if (!active.has(span)) {
          span.replaceWith(...span.childNodes);
          changed = true;
        }
      }
      for (const { range, tracking } of metrics) {
        const parent = range.startContainer.parentElement;
        if (parent.closest('.cm-embed-block')) throw Error('Widget in editor metrics');
        if (parent.matches('.inkcommons-word')) continue;
        const span = document.createElement('span');
        span.className = 'inkcommons-word';
        span.style.letterSpacing = tracking + 'px';
        range.surroundContents(span);
        changed = true;
      }
      return changed;
    };
    window.view = ink.mountCursiveTyping(root, ink.livePreviewSelector, options,
      error => { throw error; }, align);
    window.configure = elements =>
      view.configure(ink.typingOptions({ ...options, elements }));
  });
  await page.waitForFunction(() => words().includes('Conseil'));
  const all = await page.evaluate(() => words());
  for (const token of ['Carnet', 'Au', 'Dimanche', 'brume', 'Prendre', 'Dessiner',
    'martin', 'Étape', 'Rive', 'calmes', 'Revenir']) assert.ok(all.includes(token), token);
  assert.equal(all.filter(word => word === 'Conseil').length, 1);
  const sizes = await page.evaluate(() =>
    ['Carnet', 'Au', 'Dimanche', 'brume'].map(token =>
      document.querySelectorAll('canvas')[words().indexOf(token)].height));
  assert.ok(sizes.every((size, i) => !i || sizes[i - 1] > size));
  // A tighter theme line-height must shrink the strokes, not crop them.
  const headingInkHeight = () => page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    const { width, height } = canvas;
    const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
    const rows = new Set();
    for (let i = 3; i < data.length; i += 4)
      if (data[i]) rows.add(Math.floor(i / 4 / width));
    return rows.size;
  });
  // A line that holds an embedded widget keeps the theme's sizing, as the host marks it.
  const embedSizes = await page.evaluate(() => {
    root.insertAdjacentHTML('beforeend', '<div class="cm-line">Plain</div><div class="cm-line inkcommons-embed-line">Inline <span class="math math-block cm-embed-block">x</span></div>');
    const [plain, embed] = Array.from(root.children).slice(-2);
    const sizes = [plain, embed].map(line => getComputedStyle(line).fontSize);
    plain.remove();
    embed.remove();
    return sizes;
  });
  assert.notEqual(embedSizes[0], embedSizes[1]);
  assert.equal(embedSizes[1], await page.evaluate(() => getComputedStyle(root).fontSize));
  const normalHeight = await headingInkHeight();
  await page.locator('.HyperMD-header-1').evaluate(el => el.style.lineHeight = '1');
  await page.evaluate(() => new Promise(requestAnimationFrame));
  assert.ok(await headingInkHeight() < normalHeight);
  await page.locator('.HyperMD-header-1').evaluate(el => el.style.removeProperty('line-height'));
  await page.evaluate(() => new Promise(requestAnimationFrame));
  assert.equal(await headingInkHeight(), normalHeight);
  const rows = await page.evaluate(() => {
    const cell = root.querySelector('td:nth-child(2)');
    const bounds = cell.getBoundingClientRect();
    const lines = new Set();
    for (const range of CSS.highlights.get('inkcommons-cursive')) {
      if (!cell.contains(range.startContainer)) continue;
      const rect = range.getBoundingClientRect();
      if (rect.left < bounds.left || rect.right > bounds.right) throw Error('Overflow');
      lines.add(rect.top);
    }
    return lines.size;
  });
  assert.ok(rows > 1);
  // Native spaces survive even if the nib paints over them. Compare the
  // actual pixel extents of neighbouring canvases in viewport coordinates.
  for (const hand of await page.evaluate(() => ink.hands)) {
    const gaps = await page.evaluate(async hand => {
      view.configure({ ...options, hand });
      await new Promise(requestAnimationFrame);
      const canvases = document.querySelectorAll('.inkcommons-typing-layer canvas');
      const gaps = [];
      let previous;
      Array.from(CSS.highlights.get('inkcommons-cursive')).forEach((range, index) => {
        const cell = range.startContainer.parentElement.closest('td');
        if (!cell) return;
        const canvas = canvases[index];
        const { width, height } = canvas;
        const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
        let first = width, last = -1;
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] <= 10) continue;
          const x = Math.floor(i / 4) % width;
          first = Math.min(first, x);
          last = Math.max(last, x);
        }
        if (last < first) throw Error('Empty canvas for ' + range);
        const box = canvas.getBoundingClientRect();
        const scale = box.width / width;
        const top = range.getBoundingClientRect().top;
        const text = range.toString();
        if (cell === previous?.cell && top === previous.top && /^\p{L}/u.test(text)) {
          const left = box.left + first * scale;
          gaps.push({ pair: previous.text + ' ' + text, pixels: left - previous.right });
        }
        previous = { cell, top, text, right: box.left + (last + 1) * scale };
      });
      return gaps;
    }, hand);
    for (const pair of ['dans les', 'les eaux', 'sur les', 'les montagnes'])
      assert.ok(gaps.some(gap => gap.pair === pair), hand + ' missing ' + pair);
    for (const { pair, pixels } of gaps)
      assert.ok(pixels >= 5, hand + ' ' + pair + ' gap ' + pixels + 'px');
  }
  await page.evaluate(async () => {
    view.configure(options);
    await new Promise(requestAnimationFrame);
  });
  if (process.env.CURSIVE_SCREENSHOTS)
    await page.screenshot({ path: '/tmp/cursive-elements-on.png' });

  const cell = page.locator('td').first();
  await cell.focus();
  await page.waitForFunction(() => !words().includes('Rive') && words().includes('Belvédère'));
  await cell.blur();
  await page.waitForFunction(() => words().includes('Rive'));
  await cell.evaluate(td => td.classList.add('is-editing'));
  await page.waitForFunction(() => !words().includes('Rive'));
  await cell.evaluate(td => {
    td.classList.remove('is-editing');
    td.innerHTML = '<div class="cm-editor"><div class="cm-content" contenteditable="true">Berge</div></div>';
  });
  await page.evaluate(() => new Promise(requestAnimationFrame));
  assert.ok(!(await page.evaluate(() => words())).includes('Berge'));
  await cell.evaluate(td => td.innerHTML = '<div class="table-cell-wrapper">Rive nord</div>');
  await page.waitForFunction(() => words().includes('Rive'));
  await page.locator('.callout').evaluate(el => el.hidden = true);
  await page.waitForFunction(() => !words().includes('Conseil'));
  await page.locator('.callout').evaluate(el => el.hidden = false);
  await page.waitForFunction(() => words().includes('Conseil'));
  await page.locator('.HyperMD-header-1').click();
  await page.waitForFunction(() => !document.querySelector('.inkcommons-pen').hidden);
  await page.evaluate(() => configure({ headings: false, tables: false }));
  await page.waitForFunction(() => !words().includes('Carnet') && !words().includes('Étape'));
  assert.ok(await page.locator('.inkcommons-pen').isHidden());
  assert.equal(await page.locator('.HyperMD-header .inkcommons-word').count(), 0);
  await page.evaluate(() => {
    root.blur();
    getSelection().removeAllRanges();
  });
  const off = await page.evaluate(() => words());
  for (const token of ['Au', 'Dimanche', 'Rive', 'calmes']) assert.ok(!off.includes(token));
  for (const token of ['brume', 'Dessiner', 'Conseil']) assert.ok(off.includes(token));
  if (process.env.CURSIVE_SCREENSHOTS)
    await page.screenshot({ path: '/tmp/cursive-elements-off.png' });

  await page.evaluate(() => {
    root.insertAdjacentHTML('beforeend', `
      <div class="cm-line HyperMD-table-row">Source</div>
      <div class="cm-line HyperMD-footnote">Footnote</div>
      <div class="cm-line"><span class="cm-inline-code">Code</span><span class="cm-comment">Comment</span>
      <span class="cm-math">Math</span><span class="cm-hashtag">Tag</span>https://example.org</div>
      <div class="cm-embed-block" contenteditable="false">Other</div>`);
    configure({});
  });
  await page.waitForFunction(() => words().includes('Source') && words().includes('Footnote'));
  for (const token of ['Code', 'Comment', 'Math', 'Tag', 'https', 'example', 'Other'])
    assert.ok(!(await page.evaluate(() => words())).includes(token), token);
  for (const [type, token] of Object.entries({
    paragraphs: 'brume', tasks: 'Dessiner', lists: 'Prendre', quotes: 'martin',
    tables: 'Source', headings: 'Dimanche', callouts: 'Revenir', footnotes: 'Footnote',
  })) {
    await page.evaluate(type => configure({ [type]: false }), type);
    await page.waitForFunction(token => !words().includes(token), token);
    if (type !== 'lists') assert.ok(await page.evaluate(() => words().includes('Prendre')));
    if (type !== 'tasks') assert.ok(await page.evaluate(() => words().includes('Dessiner')));
  }
  await page.evaluate(() => view.dispose());
  assert.deepEqual(await page.evaluate(() => words()), []);
  assert.deepEqual(errors, []);
  console.log(
    'Cursive typing, content switches, Live Preview widgets, exclusions, motion, undo, IME and cleanup passed.',
  );
} finally {
  await browser.close();
}
