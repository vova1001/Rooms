import { useCallback, useEffect, useRef, useState } from 'react';
import { getMyBookings, getMyEvents, joinEvent } from '../api/http';
import { getErrorMessage, getRequestError } from '../utils/requestErrors';

const joinErrors = {
  'already booked': 'У вас уже есть запись на это мероприятие. Проверьте её статус в профиле.',
  'event already started': 'Мероприятие уже началось. Запись закрыта.',
  'no seats left': 'Свободных мест больше нет.',
  'event not found': 'Мероприятие больше недоступно.',
};

export default function useEventBookings(refreshSession) {
  const [bookings, setBookings] = useState({});
  const [organized, setOrganized] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [pending, setPending] = useState({});
  const [errors, setErrors] = useState({});
  const inFlight = useRef(new Set());
  const reloadInFlight = useRef(null);
  const version = useRef(0);
  const active = useRef(false);

  const reload = useCallback(async (background = false) => {
    if (reloadInFlight.current !== null) return;
    const requestVersion = ++version.current;
    reloadInFlight.current = requestVersion;
    if (!background) { setLoading(true); setLoadError(''); }
    try {
      const [items, ownedEvents] = await Promise.all([getMyBookings(), getMyEvents()]);
      if (!active.current || requestVersion !== version.current) return;
      setBookings(Object.fromEntries(items.map((item) => [item.event_id, item])));
      setOrganized(Object.fromEntries(ownedEvents.map((event) => [event.id, event])));
      setLoadError('');
    } catch (err) {
      if (!active.current || requestVersion !== version.current) return;
      if (err.status === 401) await refreshSession();
      if (active.current && requestVersion === version.current) setLoadError('Не удалось проверить ваши записи и мероприятия. Повторите загрузку перед записью.');
    } finally {
      if (reloadInFlight.current === requestVersion) reloadInFlight.current = null;
      if (active.current && requestVersion === version.current) setLoading(false);
    }
  }, [refreshSession]);

  useEffect(() => {
    active.current = true;
    reload();
    const update = () => { if (document.visibilityState === 'visible') reload(true); };
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    const timer = window.setInterval(update, 30000);
    return () => { active.current = false; version.current++; reloadInFlight.current = null; window.removeEventListener('focus', update); document.removeEventListener('visibilitychange', update); window.clearInterval(timer); };
  }, [reload]);

  async function join(event) {
    if (loading || loadError || organized[event.id] || bookings[event.id] || inFlight.current.has(event.id)) return;
    if (new Date(event.starts_at).getTime() <= Date.now()) {
      setErrors((current) => ({ ...current, [event.id]: joinErrors['event already started'] }));
      return;
    }
    inFlight.current.add(event.id);
    setPending((current) => ({ ...current, [event.id]: true }));
    setErrors((current) => ({ ...current, [event.id]: '' }));
    try {
      const booking = await joinEvent(event.id);
      if (!active.current) return;
      version.current++;
      setLoading(false);
      setBookings((current) => ({ ...current, [event.id]: booking }));
      return booking;
    } catch (err) {
      if (!active.current) return;
      if (err.status === 401) await refreshSession();
      if (!active.current) return;
      const fallback = event.is_free ? 'Не удалось отправить заявку. Попробуйте ещё раз.' : 'Не удалось оформить тестовую покупку. Попробуйте ещё раз.';
      setErrors((current) => ({ ...current, [event.id]: joinErrors[getErrorMessage(err)] || getRequestError(err, fallback) }));
      if (err.status === 409) await reload();
    } finally {
      inFlight.current.delete(event.id);
      if (active.current) setPending((current) => ({ ...current, [event.id]: false }));
    }
  }
  function removeBooking(booking) {
    version.current++;
    reloadInFlight.current = null;
    setLoading(false);
    setErrors((current) => ({ ...current, [booking.event_id]: '' }));
    setBookings((current) => {
      if (current[booking.event_id]?.id !== booking.id) return current;
      const next = { ...current };
      delete next[booking.event_id];
      return next;
    });
    reload(true);
  }
  return { bookings, organized, loading, loadError, pending, errors, reload, join, removeBooking };
}
