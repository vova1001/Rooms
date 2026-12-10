import { useEffect, useState } from 'react';
import { CalendarPlus, Check, Clock, Ticket, X } from 'lucide-react';
import { getBookingDisplayStatus } from '../utils/bookings';
import CancelBookingButton from './CancelBookingButton';
import EventRoomEntry from './EventRoomEntry';

const statuses = {
  pending: { label: 'Заявка на рассмотрении', Icon: Clock },
  confirmed: { label: 'Вы записаны на мероприятие', Icon: Check },
  rejected: { label: 'Заявка отклонена', Icon: X },
  unresolved: { label: 'Рассмотрение заявки закрыто', Icon: Clock },
};

export default function EventBookingAction({ event, booking, isOrganizer, loading, sending, error, onJoin, onCancelled, onRefresh, refreshSession }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 15000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); document.removeEventListener('visibilitychange', update); };
  }, []);
  const started = new Date(event.starts_at).getTime() <= now;
  const full = event.is_full || (event.capacity > 0 && event.participants_count >= event.capacity);
  const displayStatus = booking && getBookingDisplayStatus(booking, event, now);
  const status = statuses[displayStatus];
  const ActionIcon = event.is_free ? CalendarPlus : Ticket;
  const actionLabel = event.is_free ? 'Подать заявку' : `Купить за ${new Intl.NumberFormat('ru-RU', { style: 'currency', currency: event.currency }).format(event.price_minor / 100)}`;
  return (
    <div className="event-booking-area">
      <div className="event-booking-row">
        <span className="event-seat-count">{event.capacity > 0 ? `${event.participants_count} из ${event.capacity} мест занято` : 'Без ограничения мест'}</span>
        <div className="event-booking-controls">
          {isOrganizer ? <span className="event-booking-status is-confirmed"><Check size={16} />Вы организатор</span>
            : status ? <span className={`event-booking-status is-${displayStatus}`} role="status"><status.Icon size={16} />{status.label}</span>
            : booking ? <span className="event-booking-status" role="status">Запись уже оформлена</span>
            : <button className="primary-button" type="button" disabled={loading || sending || started || full} onClick={() => onJoin(event)}><ActionIcon size={17} />{sending ? event.is_free ? 'Отправляем…' : 'Оформляем…' : started ? 'Запись закрыта' : full ? 'Мест нет' : loading ? 'Проверяем записи…' : actionLabel}</button>}
          {!isOrganizer && booking && <CancelBookingButton booking={booking} event={event} now={now} disabled={loading || sending} refreshSession={refreshSession} onCancelled={onCancelled} onRefresh={onRefresh} />}
          <EventRoomEntry event={event} booking={booking} isOrganizer={isOrganizer} now={now} disabled={loading} />
        </div>
      </div>
      {!isOrganizer && !booking && !started && !full && !loading && <p className="event-booking-hint">{event.is_free ? 'Заявку рассмотрит организатор.' : 'Тестовая покупка: реальные деньги не списываются. Участие подтверждается сразу.'}</p>}
      {!isOrganizer && error && <div className="error-message" role="alert">{error}</div>}
    </div>
  );
}
