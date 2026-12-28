import { expect, it } from 'vitest';
import { clock, dbToGain, decibels, errorText, gainToDb } from '../src/lib/format';

it('formats timers and levels', () => {
  expect(clock(3725.9)).toBe('01:02:05');
  expect(clock(-1)).toBe('00:00:00');
  expect(decibels(-60)).toBe('-∞ dB');
  expect(decibels(3)).toBe('+3.0 dB');
});

it('converts between dB and gain', () => {
  expect(dbToGain(-60)).toBe(0);
  expect(dbToGain(0)).toBe(1);
  expect(gainToDb(dbToGain(-12))).toBeCloseTo(-12);
  expect(gainToDb(0)).toBe(-60);
});

it('removes Electron’s wrapper from errors', () => {
  expect(errorText(new Error("Error invoking remote method 'browser-open': Error: No page"))).toBe('No page');
});
