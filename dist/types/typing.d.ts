export declare const hands: readonly ["everyday", "connected", "anglaise", "ronde", "manuscript"];
export type Hand = (typeof hands)[number];
export declare const capitalModes: readonly ["sentence", "word", "always", "never"];
export type OrnateCapitals = (typeof capitalModes)[number];
export declare const timings: readonly ["letter", "lift", "word"];
export type MarkTiming = (typeof timings)[number];
declare const elementDefaults: Readonly<{
    paragraphs: true;
    lists: true;
    tasks: true;
    quotes: true;
    headings: true;
    tables: true;
    callouts: true;
    footnotes: true;
}>;
type ContentType = keyof typeof elementDefaults;
export type TypingElements = Record<ContentType, boolean>;
export interface TypingOptions {
    accents: MarkTiming;
    dots: MarkTiming;
    tBars: MarkTiming;
    enabled: boolean;
    animate: boolean;
    hand: Hand;
    ornateCapitals: OrnateCapitals;
    speed: number;
    left: boolean;
    pen: boolean;
    links: boolean;
    elements: TypingElements;
}
export declare const defaults: Readonly<TypingOptions>;
export declare function typingOptions(input: unknown): TypingOptions;
export interface WordMetric {
    range: Range;
    tracking: number;
}
export type AlignWords = (metrics: WordMetric[]) => boolean;
export interface TypingLayer {
    configure(options: TypingOptions): void;
    refresh(typed?: boolean): void;
    dispose(): void;
}
/** Live Preview owns both editable lines and non-editable rendered widgets. */
export declare const livePreviewSelector: string;
/** The editor owns its DOM and history. Only paint ranges and a sibling layer. */
export declare function mountCursiveTyping(root: HTMLElement, selector: string, initial: TypingOptions, onError?: (error: unknown) => void, alignWords?: AlignWords): TypingLayer;
export {};
