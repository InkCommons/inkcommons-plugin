import type { Drawing } from '@inkcommons/core';
import { makeTimeline, visibleDrawing, type ReplayTimeline } from './replay';

export class ReplayControls {
  private drawing: Drawing;
  private timeline: ReplayTimeline;
  private position: number;
  private frame: number | null = null;
  private lastTick: number | null = null;
  private readonly play: HTMLButtonElement;
  private readonly reset: HTMLButtonElement;
  private readonly slider: HTMLInputElement;
  private readonly label: HTMLElement;
  private readonly playIcon: HTMLElement;
  constructor(private host: HTMLElement, drawing: Drawing, private render: (drawing: Drawing) => void, private icon: (el: HTMLElement, name: string) => void = (el, name) => { el.textContent = ({ play: '▶', pause: '❚❚', 'rotate-ccw': '↺' } as Record<string, string>)[name] ?? ''; }) {
    this.drawing = drawing; this.timeline = makeTimeline(drawing); this.position = this.timeline.duration;
    host.classList.add('inkcommons-replay');
    const doc = host.ownerDocument;
    this.play = doc.createElement('button');
    this.play.className = 'clickable-icon inkcommons-icon-button';
    this.playIcon = doc.createElement('span');
    this.play.append(this.playIcon); this.setPlayLabel('Play'); this.icon(this.playIcon, 'play');
    this.reset = doc.createElement('button');
    this.reset.className = 'clickable-icon inkcommons-icon-button';
    this.reset.setAttribute('aria-label', 'Reset'); this.reset.title = 'Reset';
    const resetIcon = doc.createElement('span'); this.icon(resetIcon, 'rotate-ccw'); this.reset.append(resetIcon);
    this.slider = doc.createElement('input'); this.slider.type = 'range'; this.slider.min = '0'; this.slider.step = '1'; this.slider.setAttribute('aria-label', 'Replay position');
    this.label = doc.createElement('span'); this.label.className = 'inkcommons-replay-time';
    host.append(this.play, this.reset, this.slider, this.label);
    this.play.addEventListener('click', this.toggle);
    this.reset.addEventListener('click', this.rewind);
    this.slider.addEventListener('input', this.seek);
    this.refresh();
  }
  private readonly toggle = (): void => {
    if (this.frame !== null) { this.pause(); return; }
    if (this.position >= this.timeline.duration) this.position = 0;
    this.lastTick = null; this.setPlayLabel('Pause'); this.icon(this.playIcon, 'pause');
    this.frame = (this.host.ownerDocument.defaultView ?? window).requestAnimationFrame(this.tick);
    this.refresh();
  };
  private readonly tick = (now: number): void => {
    if (this.lastTick !== null) this.position = Math.min(this.timeline.duration, this.position + Math.max(0, now - this.lastTick));
    this.lastTick = now; this.refresh();
    if (this.position >= this.timeline.duration) { this.pause(); return; }
    this.frame = (this.host.ownerDocument.defaultView ?? window).requestAnimationFrame(this.tick);
  };
  private pause(): void {
    if (this.frame !== null) (this.host.ownerDocument.defaultView ?? window).cancelAnimationFrame(this.frame);
    this.frame = null; this.lastTick = null; this.setPlayLabel('Play'); this.icon(this.playIcon, 'play');
  }
  private setPlayLabel(label: string): void { this.play.setAttribute('aria-label', label); this.play.title = label; }
  private readonly rewind = (): void => { this.pause(); this.position = 0; this.refresh(); };
  private readonly seek = (): void => { this.pause(); this.position = Number(this.slider.value); this.refresh(); };
  private refresh(): void {
    this.slider.max = String(Math.ceil(this.timeline.duration));
    this.slider.value = String(Math.round(this.position));
    this.slider.disabled = this.timeline.duration === 0;
    this.label.textContent = `${(this.position / 1000).toFixed(1)} / ${(this.timeline.duration / 1000).toFixed(1)} s`;
    this.label.title = this.timeline.mode === 'recorded' ? 'Recorded timing' : this.timeline.mode === 'stroke-local' ? 'Stroke timing' : 'Approximate timing';
    this.label.setAttribute('aria-label', `${this.label.textContent}, ${this.label.title}`);
    this.render(this.position >= this.timeline.duration ? this.drawing : visibleDrawing(this.drawing, this.timeline, this.position));
  }
  update(drawing: Drawing): void {
    this.pause(); this.drawing = drawing; this.timeline = makeTimeline(drawing); this.position = this.timeline.duration; this.refresh();
  }
  destroy(): void {
    this.pause(); this.play.removeEventListener('click', this.toggle); this.reset.removeEventListener('click', this.rewind); this.slider.removeEventListener('input', this.seek); this.host.replaceChildren();
  }
}
