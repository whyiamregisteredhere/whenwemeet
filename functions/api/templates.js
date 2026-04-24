// GET /api/templates — Starter event templates
import { handleOptions, jsonResponse, errorResponse } from './_helpers.js';

const TEMPLATES = [
  {
    id: 'study-group',
    name: 'Study Group',
    description: 'Find a time for your study group to meet regularly.',
    suggested_title: 'Study Group Session',
    event_type: 'recurring',
    event_timezone: 'America/New_York',
    slot_duration_minutes: 60,
    proposed_slots: [
      { weekday: 1, time: '18:00' },
      { weekday: 3, time: '18:00' },
      { weekday: 5, time: '14:00' },
    ],
  },
  {
    id: 'standup',
    name: 'Daily Standup',
    description: 'Schedule a daily standup meeting for your team.',
    suggested_title: 'Team Standup',
    event_type: 'recurring',
    event_timezone: 'America/New_York',
    slot_duration_minutes: 15,
    proposed_slots: [
      { weekday: 1, time: '09:00' },
      { weekday: 2, time: '09:00' },
      { weekday: 3, time: '09:00' },
      { weekday: 4, time: '09:00' },
      { weekday: 5, time: '09:00' },
    ],
  },
  {
    id: 'dnd-night',
    name: 'D&D Night',
    description: 'Coordinate your next tabletop gaming session.',
    suggested_title: 'D&D Session',
    event_type: 'one_time',
    event_timezone: 'America/New_York',
    slot_duration_minutes: 180,
    proposed_slots: [
      { weekday: 5, time: '19:00' },
      { weekday: 6, time: '14:00' },
      { weekday: 0, time: '14:00' },
    ],
  },
  {
    id: 'interview-loop',
    name: 'Interview Loop',
    description: 'Find a time for all interviewers to be available.',
    suggested_title: 'Interview — Candidate Name',
    event_type: 'one_time',
    event_timezone: 'America/New_York',
    slot_duration_minutes: 60,
    proposed_slots: [
      { weekday: 1, time: '10:00' },
      { weekday: 2, time: '14:00' },
      { weekday: 3, time: '10:00' },
      { weekday: 4, time: '14:00' },
    ],
  },
];

export async function onRequest(context) {
  const { request } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'GET') return errorResponse('Method not allowed', 405, request);

  return jsonResponse({ templates: TEMPLATES }, 200, request);
}
