import { getErrorMessage, getRequestError } from './requestErrors.js';

export const MAX_EVENT_DURATION_MS = 12 * 60 * 60 * 1000;

const validationErrors = {
  'title must be 1-200 characters': 'Название — от 1 до 200 символов.',
  'description must be at most 2000 characters': 'Описание — не больше 2000 символов.',
  'starts_at and ends_at are required': 'Укажите дату и время начала и продолжительность мероприятия.',
  'starts_at must be in the future': 'Начало мероприятия должно быть в будущем. Укажите новую дату и время.',
  'ends_at must be after starts_at': 'Продолжительность должна быть больше нуля.',
  'event can last at most 12 hours': 'Мероприятие может длиться не больше 12 часов.',
  'price_minor must be between 1 and 100000000 for a paid event': 'Цена — от 0,01 до 1 000 000 рублей.',
  'capacity must be between 0 and 1000 (0 = unlimited)': 'Число мест — целое от 0 до 1000. Ноль означает без ограничений.',
  'date must be YYYY-MM-DD': 'Не удалось распознать дату. Выберите день в календаре ещё раз.',
  'invalid time_zone': 'Не удалось распознать часовой пояс. Обновите страницу и попробуйте снова.',
  'invalid room_id': 'Не удалось определить комнату. Вернитесь к списку комнат и откройте её заново.',
  'invalid room id': 'Не удалось определить комнату. Вернитесь к списку комнат и откройте её заново.',
};

export function getEventError(error, fallback) {
  const message = getErrorMessage(error).replace(/^validation error:\s*/i, '');
  if (error?.status === 400 && Object.hasOwn(validationErrors, message)) return validationErrors[message];
  return getRequestError(error, fallback);
}

export function formatEventTimeRange(startsAt, endsAt, timeZone) {
  const start = startsAt ? new Date(startsAt) : new Date(NaN);
  const end = endsAt ? new Date(endsAt) : new Date(NaN);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return 'Дата уточняется';
  const dayFormatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const timeFormatter = new Intl.DateTimeFormat('ru-RU', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  if (dayFormatter.format(start) === dayFormatter.format(end)) {
    return `${timeFormatter.format(start)}–${timeFormatter.format(end)}`;
  }
  const yearFormatter = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric' });
  const showYear = yearFormatter.format(start) !== yearFormatter.format(end);
  const dateFormatter = new Intl.DateTimeFormat('ru-RU', { timeZone, day: 'numeric', month: 'long', ...(showYear ? { year: 'numeric' } : {}) });
  return `${dateFormatter.format(start)}, ${timeFormatter.format(start)} — ${dateFormatter.format(end)}, ${timeFormatter.format(end)}`;
}

// Date сам исправляет 31 февраля; для формы такое исправление недопустимо.
export function parseEventLocalDateTime(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute] = match.map(Number);
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.getFullYear() !== year || date.getMonth() + 1 !== month || date.getDate() !== day || date.getHours() !== hour || date.getMinutes() !== minute) return null;
  return date;
}

export function parseTypedEventDateTime(text) {
  const match = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})$/.exec(text);
  if (!match) return null;
  const [, day, month, year, hour, minute] = match;
  const value = `${year}-${month}-${day}T${hour}:${minute}`;
  return parseEventLocalDateTime(value) ? value : null;
}

export function formatEventDateTimeInput(value) {
  if (!parseEventLocalDateTime(value)) return value;
  const [date, time] = value.split('T');
  const [year, month, day] = date.split('-');
  return `${day}.${month}.${year} ${time}`;
}

export function maskEventDateTime(text, caret, previous = '', inputType = '') {
  let digits = text.replace(/\D/g, '');
  let beforeCaret = text.slice(0, caret).replace(/\D/g, '').length;
  // Backspace/Delete на разделителе должны удалять цифру, а не возвращать разделитель обратно.
  if (digits === previous.replace(/\D/g, '') && text.length < previous.length) {
    const index = inputType === 'deleteContentBackward' ? beforeCaret - 1 : beforeCaret;
    if (index >= 0 && index < digits.length) {
      digits = digits.slice(0, index) + digits.slice(index + 1);
      if (inputType === 'deleteContentBackward') beforeCaret = index;
    }
  }
  digits = digits.slice(0, 12);
  const separators = { 2: '.', 4: '.', 8: ' ', 10: ':' };
  let formatted = '';
  for (let index = 0; index < digits.length; index++) {
    formatted += digits[index];
    if (separators[index + 1]) formatted += separators[index + 1];
  }
  let position = 0;
  let seen = 0;
  while (position < formatted.length && seen < beforeCaret) {
    if (/\d/.test(formatted[position])) seen++;
    position++;
  }
  while (position < formatted.length && /\D/.test(formatted[position])) position++;
  return { text: formatted, caret: position };
}

export function buildCreateEventPayload(fields, now = Date.now()) {
  const start = parseEventLocalDateTime(fields.start);
  return buildEventPayload(fields, start, getEventEnd(start, fields), now);
}

export function getEventDuration(fields) {
  const hours = String(fields.durationHours ?? '').trim();
  const minutes = String(fields.durationMinutes ?? '').trim();
  if (!/^\d+$/.test(hours) || !/^\d+$/.test(minutes)) {
    throw new Error('Введите продолжительность целыми часами и минутами.');
  }
  if (Number(minutes) > 59) throw new Error('Минуты — целое число от 0 до 59.');
  const duration = (Number(hours) * 60 + Number(minutes)) * 60000;
  if (!Number.isSafeInteger(duration) || duration > MAX_EVENT_DURATION_MS) {
    throw new Error('Мероприятие может длиться не больше 12 часов.');
  }
  if (duration === 0) throw new Error('Продолжительность должна быть больше нуля.');
  return duration;
}

export function getEventEnd(start, fields, event) {
  const duration = getEventDuration(fields);
  const originalDuration = Date.parse(event?.ends_at) - Date.parse(event?.starts_at);
  const unchanged = duration === Math.ceil(originalDuration / 60000) * 60000;
  return start ? new Date(start.getTime() + (unchanged ? originalDuration : duration)) : null;
}

export function buildEventPayload(fields, start, end, now = Date.now()) {
  const title = fields.title.trim();
  const description = fields.description.trim();
  if (!title || [...title].length > 200) throw new Error('Название — от 1 до 200 символов.');
  if ([...description].length > 2000) throw new Error('Описание — не больше 2000 символов.');
  if (!start || !end || !Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) {
    throw new Error('Укажите корректное начало: ДД.ММ.ГГГГ ЧЧ:ММ.');
  }
  if (start.getTime() <= now) throw new Error('Начало мероприятия должно быть в будущем.');
  if (end <= start) throw new Error('Продолжительность должна быть больше нуля.');
  if (end - start > MAX_EVENT_DURATION_MS) throw new Error('Мероприятие может длиться не больше 12 часов.');

  let priceMinor = 0;
  if (!fields.isFree) {
    const price = fields.price.trim().replace(',', '.');
    if (!/^\d+(\.\d{1,2})?$/.test(price)) throw new Error('Введите цену в рублях, не больше двух знаков после запятой.');
    const [rubles, kopecks = ''] = price.split('.');
    priceMinor = Number(rubles) * 100 + Number(kopecks.padEnd(2, '0'));
    if (!Number.isSafeInteger(priceMinor) || priceMinor <= 0 || priceMinor > 100000000) {
      throw new Error('Цена — от 0,01 до 1 000 000 рублей.');
    }
  }
  const capacity = fields.capacity.trim();
  if (!/^\d+$/.test(capacity) || Number(capacity) > 1000) throw new Error('Число мест — целое от 0 до 1000. Ноль означает без ограничений.');
  return {
    title, description, starts_at: start.toISOString(), ends_at: end.toISOString(),
    is_free: fields.isFree, price_minor: priceMinor, capacity: Number(capacity),
  };
}
