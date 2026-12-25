/** A stretch of time, from one moment to another, in ms. */
export type Span = readonly [from: number, to: number];

/** How long some stretches are together, in ms. */
export const sumOf = (spans: readonly Span[]) =>
  spans.reduce((n, [from, to]) => n + to - from, 0);

/**
 * When you were there, by the signs of you: a key, the wheel, the pointer. A pause between two of them no longer than `idle` is part of a
 * stretch, as you read; a longer one is none of it, from its first moment.
 */
export class Stretches {
  private done: Span[] = [];
  private from: number | undefined;
  private last = 0;
  private readonly idle: number;
  constructor(idle: number) {
    this.idle = idle;
  }
  saw(now: number) {
    const gap = now - this.last;
    if (this.from === undefined || gap < 0 || gap > this.idle) {
      this.close();
      this.from = now;
    }
    this.last = now;
  }
  /** You left: till this moment you were there, if a sign of you wasn't long before it. */
  leave(now: number) {
    if (this.from !== undefined) {
      this.saw(now);
      this.close();
    }
  }
  /** The stretches since the last take, the one under way up to its last sign. */
  take(): Span[] {
    const { from, last } = this;
    this.close();
    if (from !== undefined) {
      this.from = last;
    }
    const { done } = this;
    this.done = [];
    return done;
  }
  private close() {
    if (this.from !== undefined && this.last > this.from) {
      this.done.push([this.from, this.last]);
    }
    this.from = undefined;
  }
}
