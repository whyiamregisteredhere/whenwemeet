export function isSchedulingIntent(text: string): boolean {
  const value = text.toLowerCase();
  return [
    'vote',
    'poll',
    'schedule',
    'find a time',
    'coordinate',
    'availability',
    'when can',
    'when works',
    'meeting time',
    'team meeting',
    'sync',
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
