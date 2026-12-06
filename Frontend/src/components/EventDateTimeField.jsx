import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { formatEventDateTimeInput, maskEventDateTime, parseEventLocalDateTime, parseTypedEventDateTime } from '../utils/events';

const pad = (value) => String(value).padStart(2, '0');
const dateKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const localDateTime = (date) => `${dateKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
const MINUTE_MS = 60000;

export default function EventDateTimeField({ id, label, value, onChange, disabled, minTime, maxTime, originalTime }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [now, setNow] = useState(Date.now);
  const minimum = Math.max(Math.floor(now / MINUTE_MS) * MINUTE_MS + MINUTE_MS, minTime ?? -Infinity);
  const maximum = maxTime ?? Infinity;
  function resolveDateTime(next) {
    const original = originalTime ? new Date(originalTime) : null;
    return original && next === localDateTime(original) ? original : parseEventLocalDateTime(next);
  }
  function firstAvailable(from, to) {
    let first = Math.ceil(Math.max(from, minimum) / MINUTE_MS) * MINUTE_MS;
    if (!available(localDateTime(new Date(first)))) first += MINUTE_MS;
    return first <= Math.min(to, maximum) ? first : null;
  }
  function available(next, currentTime = now) {
    const timestamp = resolveDateTime(next)?.getTime();
    return timestamp !== undefined && timestamp > currentTime && timestamp >= (minTime ?? -Infinity) && timestamp <= maximum;
  }
  function chooseInterval(from, to, preferred) {
    const first = firstAvailable(from, to);
    if (first === null) return;
    const timestamp = resolveDateTime(preferred)?.getTime();
    const selected = timestamp >= Math.max(from, minimum) && timestamp <= Math.min(to, maximum) ? timestamp : first;
    setDraft(localDateTime(new Date(selected)));
  }
  function chooseDay(day) {
    const key = dateKey(day);
    chooseInterval(day.getTime(), new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime() - 1, `${key}T${time}`);
  }
  function monthAvailable(step) {
    const from = new Date(month.getFullYear(), month.getMonth() + step, 1).getTime();
    const to = new Date(month.getFullYear(), month.getMonth() + step + 1, 1).getTime() - 1;
    return firstAvailable(from, to) !== null;
  }
  const trigger = useRef(null);
  const input = useRef(null);
  const pendingCaret = useRef(null);
  useLayoutEffect(() => {
    if (pendingCaret.current === null) return;
    input.current?.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  });
  function typeDateTime(event) {
    const field = event.target;
    const masked = maskEventDateTime(field.value, field.selectionStart ?? field.value.length, formatEventDateTimeInput(value), event.nativeEvent.inputType);
    pendingCaret.current = masked.caret;
    onChange(parseTypedEventDateTime(masked.text) || masked.text);
    setOpen(false);
  }
  const hours = useRef(null);
  const minutes = useRef(null);
  const [date = '', time = '18:00'] = draft.split('T');
  const [hour, minute] = time.split(':');
  useEffect(() => {
    if (!open) return;
    let timer;
    const update = () => {
      const currentTime = Date.now();
      setNow(currentTime);
      timer = window.setTimeout(update, MINUTE_MS - currentTime % MINUTE_MS);
    };
    const refresh = () => { window.clearTimeout(timer); update(); };
    update();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    for (const list of [hours.current, minutes.current]) {
      const selected = list?.querySelector('[aria-pressed="true"]');
      if (selected) list.scrollTop = selected.offsetTop - list.clientHeight / 2 + selected.clientHeight / 2;
    }
  }, [open]);
  function show() {
    if (open) { setOpen(false); return; }
    const currentTime = Date.now();
    setNow(currentTime);
    const first = Math.ceil(Math.max(currentTime + 1, minTime ?? -Infinity) / MINUTE_MS) * MINUTE_MS;
    const valid = parseEventLocalDateTime(value);
    const preferred = valid || new Date(`${dateKey(new Date(first))}T18:00`);
    const timestamp = Math.floor(Math.min(Math.max(preferred.getTime(), first), maximum) / MINUTE_MS) * MINUTE_MS;
    let initial = new Date(timestamp);
    if (!available(localDateTime(initial), currentTime)) initial = new Date(firstAvailable(first, maximum) ?? first);
    setDraft(localDateTime(initial));
    setMonth(new Date(initial.getFullYear(), initial.getMonth(), 1));
    setOpen(true);
  }
  function finish(next) {
    const currentTime = Date.now();
    if (disabled || !available(next, currentTime)) { setNow(currentTime); return; }
    onChange(next);
    setOpen(false);
    trigger.current?.focus();
  }
  const offset = (month.getDay() + 6) % 7;
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  return (
    <div className={`event-datetime-field ${open ? 'is-open' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <div className="event-date-input-row">
        <input ref={input} id={id} type="text" inputMode="numeric" autoComplete="off" placeholder="ДД.ММ.ГГГГ ЧЧ:ММ" value={formatEventDateTimeInput(value)} disabled={disabled} onChange={typeDateTime} />
        <button ref={trigger} type="button" className="event-date-trigger" disabled={disabled} aria-label={`Открыть календарь: ${label.toLowerCase()}`} aria-expanded={open} aria-controls={`${id}-picker`} onClick={show}><CalendarDays size={18} /></button>
      </div>
      {open && <div id={`${id}-picker`} className="event-datetime-picker" role="group" aria-label={`${label}: дата и время`} onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus(); } }}>
        <fieldset disabled={disabled} className="event-picker-fields">
          <legend className="event-picker-sr">{label}</legend>
          <div className="event-date-calendar">
            <div className="calendar-header">
              <button type="button" className="icon-button" aria-label="Предыдущий месяц" disabled={!monthAvailable(-1)} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft size={17} /></button>
              <strong aria-live="polite">{month.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })}</strong>
              <button type="button" className="icon-button" aria-label="Следующий месяц" disabled={!monthAvailable(1)} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight size={17} /></button>
            </div>
            <div className="calendar-grid">
              {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((day) => <span className="calendar-weekday" key={day}>{day}</span>)}
              {Array.from({ length: offset }, (_, index) => <span key={`space-${index}`} />)}
              {Array.from({ length: count }, (_, index) => {
                const key = `${month.getFullYear()}-${pad(month.getMonth() + 1)}-${pad(index + 1)}`;
                const day = new Date(month.getFullYear(), month.getMonth(), index + 1);
                const end = new Date(month.getFullYear(), month.getMonth(), index + 2).getTime() - 1;
                return <button key={key} type="button" className={`calendar-day ${date === key ? 'is-selected' : ''}`} disabled={firstAvailable(day.getTime(), end) === null} aria-label={day.toLocaleDateString('ru-RU')} aria-pressed={date === key} onClick={() => chooseDay(day)}>{index + 1}</button>;
              })}
            </div>
          </div>
          <div className="event-picker-time">
            <div><span id={`${id}-hours-label`}>Часы</span><div ref={hours} className="event-time-list" role="group" aria-labelledby={`${id}-hours-label`}>{Array.from({ length: 24 }, (_, index) => {
              const from = parseEventLocalDateTime(`${date}T${pad(index)}:00`)?.getTime() ?? NaN;
              const to = from + 60 * MINUTE_MS - 1;
              return <button type="button" key={index} disabled={firstAvailable(from, to) === null} aria-label={`${pad(index)} ч`} aria-pressed={hour === pad(index)} onClick={() => chooseInterval(from, to, `${date}T${pad(index)}:${minute}`)}>{pad(index)}</button>;
            })}</div></div>
            <div><span id={`${id}-minutes-label`}>Минуты</span><div ref={minutes} className="event-time-list" role="group" aria-labelledby={`${id}-minutes-label`}>{Array.from({ length: 60 }, (_, index) => <button type="button" key={index} disabled={!available(`${date}T${hour}:${pad(index)}`)} aria-label={`${pad(index)} мин`} aria-pressed={minute === pad(index)} onClick={() => setDraft(`${date}T${hour}:${pad(index)}`)}>{pad(index)}</button>)}</div></div>
          </div>
        </fieldset>
        <div className="event-picker-actions">
          <button type="button" className="secondary-button" disabled={disabled || firstAvailable(new Date(now).setHours(0, 0, 0, 0), new Date(now).setHours(23, 59, 59, 999)) === null} onClick={() => { const today = new Date(); chooseDay(new Date(today.getFullYear(), today.getMonth(), today.getDate())); setMonth(new Date(today.getFullYear(), today.getMonth(), 1)); }}>Сегодня</button>
          <button type="button" className="primary-button" disabled={disabled || !available(draft)} onClick={() => finish(draft)}>Готово</button>
        </div>
      </div>}
    </div>
  );
}
