/** The game clock: one place that runs every time-based rule, once per tick. */
import { errorText, type Logger } from './deps.ts';

export type TickFn = (nowMs: number) => Promise<void>;

export class GameClock {
  #running = false;

  constructor(
    private readonly steps: Array<[string, TickFn]>,
    private readonly log: Logger,
  ) {}

  async tick(nowMs: number): Promise<void> {
    if (this.#running) return;
    this.#running = true;
    try {
      for (const [name, step] of this.steps) {
        try {
          await step(nowMs);
        } catch (err) {
          this.log.error({ step: name, err: errorText(err) }, 'game clock step failed');
        }
      }
    } finally {
      this.#running = false;
    }
  }
}
