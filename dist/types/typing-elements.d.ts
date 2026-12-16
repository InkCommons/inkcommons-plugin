import type { TypingElements } from './typing';
export declare function contentType(block: Element): keyof TypingElements | null;
export declare const tableCell = ".cm-table-widget :is(th,td)";
export declare const callout = ".cm-callout,.cm-embed-block .callout";
export declare function widgetType(block: Element): "tables" | "callouts" | null;
export declare function editingCell(cell: Element): boolean;
