import type { Drawing } from '@inkcommons/core';
export interface PreviewOptions {
    crop?: boolean;
    padding?: number;
}
export declare function previewBounds(drawing: Drawing, options?: PreviewOptions): {
    x: number;
    y: number;
    width: number;
    height: number;
};
export declare function surface(drawing: Drawing, options?: PreviewOptions, owner?: Document): SVGSVGElement;
export declare function render(svg: SVGSVGElement, drawing: Drawing): void;
