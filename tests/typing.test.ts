// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { contentType, editingCell, widgetType } from '../src/typing-elements';
import { defaults, livePreviewSelector, typingOptions } from '../src/typing';

vi.mock('../vendor/cursive.wasm', () => ({ default: new Uint8Array() }));

it('migrates old preferences and normalizes individual element switches', () => {
  const elements = {
    paragraphs: true, lists: true, tasks: true, quotes: true,
    headings: true, tables: true, callouts: true, footnotes: true,
  };
  expect(typingOptions({ hand: 'ronde', links: true })).toMatchObject({
    elements, hand: 'ronde', links: true,
  });
  for (const value of [undefined, null, false, 'wrong', { headings: 0 }]) {
    expect(typingOptions({ elements: value }).elements).toEqual(elements);
  }
  const opts = typingOptions({ elements: { headings: false, tables: false, extra: true } });
  expect(opts.elements).toEqual({ ...elements, headings: false, tables: false });
  opts.elements.tasks = false;
  expect(defaults.elements).toEqual(elements);
  expect(typingOptions({}).links).toBe(false);
});

it.each([
  ['', 'paragraphs'],
  ['HyperMD-header-3', 'headings'],
  ['HyperMD-header HyperMD-header-1', 'headings'],
  ['HyperMD-list-line', 'lists'],
  ['HyperMD-list-line HyperMD-task-line', 'tasks'],
  ['HyperMD-quote', 'quotes'],
  ['HyperMD-table-row', 'tables'],
  ['HyperMD-footnote', 'footnotes'],
  ['HyperMD-codeblock HyperMD-header', null],
  ['HyperMD-frontmatter', null],
  ['HyperMD-math', null],
  ['HyperMD-comment', null],
])('classifies a %s line', (classes, expected) => {
  const block = document.createElement('div');
  block.className = 'cm-line ' + classes;
  expect(contentType(block)).toBe(expected);
});

it('selects rendered cells and callouts without opening unrelated embeds', () => {
  const root = document.createElement('div');
  root.innerHTML = `
    <div class="cm-line HyperMD-header-2">Title</div>
    <div class="cm-embed-block cm-table-widget" contenteditable="false">
      <table><tr><th>Title</th><td>Cell</td></tr></table>
    </div>
    <div class="cm-embed-block" contenteditable="false"><div class="callout">Note</div></div>
    <div class="cm-embed-block" contenteditable="false">Other</div>`;
  const blocks = Array.from(root.querySelectorAll(livePreviewSelector));
  expect(blocks.map(block => widgetType(block) ?? contentType(block)))
    .toEqual(['headings', 'tables', 'tables', 'callouts']);
  const cell = blocks[2];
  expect(editingCell(cell)).toBe(false);
  cell.innerHTML = '<div contenteditable="true">Edit</div>';
  expect(editingCell(cell)).toBe(true);
});
