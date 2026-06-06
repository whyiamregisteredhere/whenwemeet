export function log(level: 'info' | 'error', message: string, meta: Record<string, unknown> = {}): void {
  const line = { level, message, ...meta, ts: new Date().toISOString() };
  const out = JSON.stringify(line);
  if (level === 'error') {
    console.error(out);
    return;
  }
  console.log(out);
}
