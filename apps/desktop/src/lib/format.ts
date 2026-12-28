export function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
}

export function decibels(value: number): string {
  if (value <= -60) return '-∞ dB';
  return `${value > 0 ? '+' : ''}${value.toFixed(1)} dB`;
}

export function dbToGain(db: number): number {
  return db <= -60 ? 0 : 10 ** (db / 20);
}

export function gainToDb(gain: number): number {
  return gain > 0.001 ? 20 * Math.log10(gain) : -60;
}

export function errorText(error: unknown): string {
  if (error instanceof Error) {
    // Electron wraps errors from the main process.
    return error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  }
  return String(error);
}
