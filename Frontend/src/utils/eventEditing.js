import { buildEventPayload, getEventEnd, parseEventLocalDateTime } from './events.js';

function localDateTime(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (part) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function eventToFormFields(event) {
  if (!event) return { title: '', description: '', start: '', durationHours: '1', durationMinutes: '0', isFree: true, price: '', capacity: '0' };
  const duration = Math.ceil((Date.parse(event.ends_at) - Date.parse(event.starts_at)) / 60000);
  return {
    title: event.title, description: event.description || '',
    start: localDateTime(event.starts_at), durationHours: String(Math.floor(duration / 60)), durationMinutes: String(duration % 60),
    isFree: event.is_free, price: (event.price_minor / 100).toFixed(2), capacity: String(event.capacity),
  };
}

export function validateEditedCapacity(payload, event) {
  if (event && payload.capacity > 0 && payload.capacity < event.participants_count) {
    throw new Error(`Количество мест не может быть меньше числа принятых участников: ${event.participants_count}.`);
  }
}

function getEventFormStart(fields, event) {
  return event && fields.start === localDateTime(event.starts_at) ? new Date(event.starts_at) : parseEventLocalDateTime(fields.start);
}

export function getEventFormTiming(fields, event) {
  const start = getEventFormStart(fields, event);
  return { start, end: getEventEnd(start, fields) };
}

export function buildEditedEventPayload(fields, event, now = Date.now()) {
  const payload = buildEventPayload(fields, getEventFormStart(fields, event), now);
  validateEditedCapacity(payload, event);
  return payload;
}
