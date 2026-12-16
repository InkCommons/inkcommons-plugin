import type { Drawing } from '@inkcommons/core';
export declare class ReplayControls {
    private host;
    private render;
    private icon;
    private drawing;
    private timeline;
    private position;
    private frame;
    private lastTick;
    private readonly play;
    private readonly reset;
    private readonly slider;
    private readonly label;
    private readonly playIcon;
    constructor(host: HTMLElement, drawing: Drawing, render: (drawing: Drawing) => void, icon?: (el: HTMLElement, name: string) => void);
    private readonly toggle;
    private readonly tick;
    private pause;
    private setPlayLabel;
    private readonly rewind;
    private readonly seek;
    private refresh;
    update(drawing: Drawing): void;
    destroy(): void;
}
