import type { Drawing } from '@inkcommons/core';
export interface ReplayTimeline {
    mode: 'recorded' | 'stroke-local' | 'approximate';
    duration: number;
    strokes: {
        times: number[];
    }[];
}
export declare function makeTimeline(drawing: Drawing): ReplayTimeline;
export declare function visibleDrawing(drawing: Drawing, timeline: ReplayTimeline, position: number): Drawing;
