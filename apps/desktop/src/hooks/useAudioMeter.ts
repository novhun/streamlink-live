import { useEffect, useRef } from 'react';
import { audioEngine } from '../lib/audioEngine';
import type { ChannelId } from '../types';

export interface MeterReading {
  /** The level now, falling smoothly after a peak. */
  level: number;
  /** The highest recent level. */
  hold: number;
}

const FALL_DB_PER_SECOND = 26;
const HOLD_SECONDS = 1.5;

/**
 * Reads a channel's peak level on each display frame.
 * It calls back instead of returning state, so that meters don't re-render React 60 times a second.
 */
export function useAudioMeter(channel: ChannelId, onReading: (reading: MeterReading) => void): void {
  const callback = useRef(onReading);
  useEffect(() => {
    callback.current = onReading;
  });

  useEffect(() => {
    let level = -60;
    let hold = -60;
    let heldSince = 0;
    let previous = performance.now();
    let frame = 0;
    const read = (now: number) => {
      const seconds = (now - previous) / 1000;
      previous = now;
      const peak = Math.min(0, audioEngine.peak(channel));
      level = Math.max(peak, level - FALL_DB_PER_SECOND * seconds, -60);
      if (peak >= hold) {
        hold = peak;
        heldSince = now;
      } else if (now - heldSince > HOLD_SECONDS * 1000) {
        hold = Math.max(level, hold - FALL_DB_PER_SECOND * seconds);
      }
      callback.current({ level, hold });
      frame = requestAnimationFrame(read);
    };
    frame = requestAnimationFrame(read);
    return () => cancelAnimationFrame(frame);
  }, [channel]);
}
