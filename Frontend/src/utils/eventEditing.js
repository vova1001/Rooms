import { buildEventPayload, parseEventLocalDateTime } from './events.js';

function localDateTime(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (part) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function eventToFormFields(event) {
  if (!event) return { title: '', description: '', start: '', end: '', isFree: true, price: '', capacity: '0' };
  return {
    title: event.title, description: event.description || '',
    start: localDateTime(event.starts_at), end: localDateTime(event.ends_at),
    isFree: event.is_free, price: (event.price_minor / 100).toFixed(2), capacity: String(event.capacity),
  };
}

export function validateEditedCapacity(payload, event) {
  if (event && payload.capacity > 0 && payload.capacity < event.participants_count) {
    throw new Error(`Количество мест не может быть меньше числа принятых участников: ${event.participants_count}.`);
  }
}

export function buildEditedEventPayload(fields, event, now = Date.now()) {
  const original = eventToFormFields(event);
  const start = fields.start === original.start ? new Date(event.starts_at) : parseEventLocalDateTime(fields.start);
  const end = fields.end === original.end ? new Date(event.ends_at) : parseEventLocalDateTime(fields.end);
  const payload = buildEventPayload(fields, start, end, now);
  validateEditedCapacity(payload, event);
  return payload;
}
