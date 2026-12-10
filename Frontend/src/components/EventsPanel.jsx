import { ChevronLeft, ChevronRight, CalendarDays, Clock, Lock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getEvents } from '../api/http';
import useEventBookings from '../hooks/useEventBookings';
import EventBookingAction from './EventBookingAction';
import { formatEventTimeRange, getEventError } from '../utils/events';
import { includeOngoingEvents } from '../utils/eventAccess';

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export default function EventsPanel({ refreshSession, roomId, initialDate }) {
  const applications = useEventBookings(refreshSession);
  const [today, setToday] = useState(() => new Date());
  const [selected, setSelected] = useState(() => dateKey(initialDate ? new Date(initialDate) : today));
  const [month, setMonth] = useState(() => { const date = initialDate ? new Date(initialDate) : today; return new Date(date.getFullYear(), date.getMonth(), 1); });
  const [eventData, setEventData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [now, setNow] = useState(Date.now);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const items = eventData?.date === selected && eventData.timeZone === timeZone && eventData.roomId === roomId ? eventData.items : [];
  const events = includeOngoingEvents(items, applications.bookings, applications.organized, selected, timeZone, roomId, now);
  const loadError = error || applications.loadError;

  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 15000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); document.removeEventListener('visibilitychange', update); };
  }, []);

  useEffect(() => {
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const timer = window.setTimeout(() => setToday(new Date()), midnight.getTime() - now.getTime());
    return () => window.clearTimeout(timer);
  }, [today]);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    async function load() {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        const data = await getEvents(selected, timeZone, roomId);
        if (active) { setEventData({ date: selected, timeZone, roomId, items: data.items }); setError(''); }
      } catch (err) {
        if (!active) return;
        if (err.status === 401) await refreshSession();
        if (active) setError(getEventError(err, 'Не удалось загрузить мероприятия. Попробуйте ещё раз.'));
      } finally {
        inFlight = false;
        if (active) setLoading(false);
      }
    }
    const update = () => {
      if (document.visibilityState !== 'visible') return;
      setToday(new Date());
      load();
    };
    setLoading(true);
    setError('');
    load();
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    const timer = window.setInterval(update, 30000);
    return () => { active = false; window.removeEventListener('focus', update); document.removeEventListener('visibilitychange', update); window.clearInterval(timer); };
  }, [selected, timeZone, retry, refreshSession, roomId]);

  const offset = (month.getDay() + 6) % 7;
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  function moveMonth(step) {
    const next = new Date(month.getFullYear(), month.getMonth() + step, 1);
    setMonth(next);
    setSelected(dateKey(next));
  }
  async function join(event) {
    const booking = await applications.join(event);
    if (booking?.status === 'confirmed') setRetry((value) => value + 1);
  }

  return (
    <section className="events-layout" aria-label="Мероприятия">
      <h2 className="events-date-heading">{new Date(`${selected}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}</h2>
      <aside className="events-calendar">
        <div className="calendar-header">
          <button className="icon-button" type="button" aria-label="Предыдущий месяц" onClick={() => moveMonth(-1)}><ChevronLeft size={18} /></button>
          <strong aria-live="polite">{month.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })}</strong>
          <button className="icon-button" type="button" aria-label="Следующий месяц" onClick={() => moveMonth(1)}><ChevronRight size={18} /></button>
        </div>
        <div className="calendar-grid">
          {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((day) => <span className="calendar-weekday" key={day}>{day}</span>)}
          {Array.from({ length: offset }, (_, index) => <span key={`empty-${index}`} />)}
          {Array.from({ length: count }, (_, index) => {
            const date = new Date(month.getFullYear(), month.getMonth(), index + 1);
            const key = dateKey(date);
            return <button type="button" key={key} className={`calendar-day ${key === selected ? 'is-selected' : ''} ${key === dateKey(today) ? 'is-today' : ''}`} aria-pressed={key === selected} aria-label={date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })} onClick={() => setSelected(key)}>{index + 1}</button>;
          })}
        </div>
        <button className="secondary-button full" type="button" onClick={() => { const now = new Date(); setToday(now); setMonth(new Date(now.getFullYear(), now.getMonth(), 1)); setSelected(dateKey(now)); }}>Сегодня</button>
        <p className="events-timezone">Часовой пояс: {timeZone}</p>
      </aside>
      <div className="events-feed" aria-busy={loading}>
        {loadError && <div className="events-error"><div className="error-banner" role="alert">{loadError}</div><button type="button" className="secondary-button" disabled={loading || applications.loading} onClick={() => { setRetry((value) => value + 1); applications.reload(); }}>{loading || applications.loading ? 'Обновляем…' : 'Попробовать снова'}</button></div>}
        {loading && !events.length ? <div className="empty-state" role="status"><div className="loader" /><p>Загружаем мероприятия…</p></div> : events.length ? events.map((event) => (
          <article className="event-card" key={event.id}>
            <div className="event-card-meta"><span className="event-time-range"><Clock size={15} /><span>{formatEventTimeRange(event.starts_at, event.ends_at, timeZone)}</span></span><span className="event-price">{event.is_free ? 'Бесплатно' : new Intl.NumberFormat('ru-RU', { style: 'currency', currency: event.currency }).format(event.price_minor / 100)}</span></div>
            <h3>{event.title}</h3><p>{event.description}</p>
            <div className="event-room">{event.room.visibility === 'closed' && <Lock size={14} />}{event.room.name}{event.room.visibility === 'closed' && ' · вход по коду'}</div>
            <EventBookingAction event={event} booking={applications.bookings[event.id]} isOrganizer={Boolean(applications.organized[event.id])} loading={applications.loading || Boolean(applications.loadError)} sending={Boolean(applications.pending[event.id])} error={applications.errors[event.id]} onJoin={join} refreshSession={refreshSession}
              onCancelled={(booking) => { applications.removeBooking(booking); setRetry((value) => value + 1); }}
              onRefresh={() => { applications.reload(); setRetry((value) => value + 1); }} />
          </article>
        )) : !error && <div className="empty-state"><CalendarDays size={30} /><h3>{roomId ? 'В комнате пока нет встреч на этот день' : 'На этот день планов нет'}</h3><p>Выберите другую дату в календаре.</p></div>}
      </div>
    </section>
  );
}
