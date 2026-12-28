/**
 * A steady clock in a worker: it keeps time while the window is hidden or the display sleeps.
 *
 * A tick is only sent once the last one was handled. On a slow computer, frames are skipped
 * instead of queued, which leaves time for clicks and typing.
 */

const WORKER = `
  let next = 0, interval = 0, timer = 0, busy = false;
  const step = () => {
    const now = performance.now();
    if (!busy) {
      busy = true;
      postMessage(0);
    }
    // Timers can fire a little early, so always move on by at least one frame.
    do next += interval; while (next <= now);
    timer = setTimeout(step, next - performance.now());
  };
  onmessage = ({ data }) => {
    if (data === 'done') {
      busy = false;
      return;
    }
    clearTimeout(timer);
    interval = 1000 / data;
    next = performance.now() + interval;
    timer = setTimeout(step, interval);
  };
`;

export class Ticker {
  private readonly worker: Worker;

  constructor(onTick: () => void) {
    const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }));
    this.worker = new Worker(url);
    URL.revokeObjectURL(url);
    this.worker.onmessage = () => {
      try {
        onTick();
      } finally {
        this.worker.postMessage('done');
      }
    };
  }

  setRate(fps: number): void {
    this.worker.postMessage(fps);
  }
}
