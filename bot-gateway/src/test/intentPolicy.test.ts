import { describe, expect, it } from 'vitest';
import { isSchedulingIntent } from '../guardrails/intentPolicy.js';

describe('isSchedulingIntent', () => {
  it('recognizes scheduling words in supported provider-smoke languages', () => {
    expect(isSchedulingIntent('create a poll for next week')).toBe(true);
    expect(isSchedulingIntent('help me find a time for team meeting')).toBe(true);
    expect(isSchedulingIntent('when works for design sync')).toBe(true);
    expect(isSchedulingIntent('створи голосування для зустрічі')).toBe(true);
    expect(isSchedulingIntent('создай опрос для встречи')).toBe(true);
    expect(isSchedulingIntent('टीम मीटिंग के लिए वोट बनाओ')).toBe(true);
    expect(isSchedulingIntent('crea una votación para la reunión')).toBe(true);
    expect(isSchedulingIntent('crée un sondage pour la réunion')).toBe(true);
    expect(isSchedulingIntent('会議の投票を作成して')).toBe(true);
  });

  it('does not treat unrelated text as scheduling intent', () => {
    expect(isSchedulingIntent('hello')).toBe(false);
    expect(isSchedulingIntent('banana')).toBe(false);
  });
});
