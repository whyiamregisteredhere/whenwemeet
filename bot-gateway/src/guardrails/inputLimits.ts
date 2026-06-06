export const MAX_INPUT_CHARS = 4000;

export function clampInput(text: string): string {
  return text.slice(0, MAX_INPUT_CHARS);
}
