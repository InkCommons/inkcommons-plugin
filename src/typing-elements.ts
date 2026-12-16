import type { TypingElements } from './typing';

// A task is also a list item. More specific classes take precedence over
// the surrounding list or quote. Unclassified host blocks behave like p.
export function contentType(block: Element): keyof TypingElements | null {
  if (
    block.matches('.HyperMD-codeblock,.HyperMD-frontmatter,.HyperMD-math,.HyperMD-comment') ||
    block.querySelector('.cm-hmd-codeblock,.cm-hmd-frontmatter,.cm-formatting-code-block,.cm-embed-block,.inkcommons-live-widget')
  ) return null;
  if (block.matches('.HyperMD-header,[class*="HyperMD-header-"],h1,h2,h3,h4,h5,h6')) return 'headings';
  if (block.matches('.HyperMD-table-row')) return 'tables';
  if (block.matches('.HyperMD-footnote')) return 'footnotes';
  if (block.matches('.HyperMD-task-line,li.task-list-item')) return 'tasks';
  if (block.matches('.HyperMD-list-line,li')) return 'lists';
  if (block.matches('.HyperMD-quote,blockquote')) return 'quotes';
  return 'paragraphs';
}
