export function redactSecret(value: string): string {
  if (!value) return '';
  return value.slice(0, 4) + '...';
}
