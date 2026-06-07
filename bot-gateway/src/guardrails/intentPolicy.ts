export function isSchedulingIntent(text: string): boolean {
  const value = text.toLowerCase();
  return [
    'vote',
    'poll',
    'schedule',
    'голосування',
    'зустріч',
    'опрос',
    'голосование',
    'встреч',
    'वोट',
    'मतदान',
    'मीटिंग',
    'votación',
    'encuesta',
    'reunión',
    'sondage',
    'réunion',
    '投票',
    '会議'
  ].some((keyword) => value.includes(keyword));
}
