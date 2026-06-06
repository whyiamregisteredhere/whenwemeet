export function canSpendTokens(current: number, cap: number): boolean {
  return current < cap;
}
