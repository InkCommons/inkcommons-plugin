export declare const hands: readonly ["everyday", "connected", "anglaise", "ronde", "manuscript"];
export type Hand = (typeof hands)[number];
export declare const capitalModes: readonly ["sentence", "word", "always", "never"];
export type OrnateCapitals = (typeof capitalModes)[number];
export declare const timings: readonly ["letter", "lift", "word"];
export type MarkTiming = (typeof timings)[number];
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
/** The editor owns its DOM and history. Only paint ranges and a sibling layer. */
export declare function mountCursiveTyping(root: HTMLElement, selector: string, initial: TypingOptions, onError?: (error: unknown) => void, alignWords?: AlignWords): TypingLayer;
