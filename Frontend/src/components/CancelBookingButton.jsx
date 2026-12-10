import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { cancelBooking } from '../api/http';
import { canCancelBooking } from '../utils/bookings';
import { getErrorMessage, getRequestError } from '../utils/requestErrors';

const errors = {
  'booking not found': 'Заявка не найдена. Обновите список записей.',
  'event already started': 'Мероприятие уже началось. Отменить заявку нельзя.',
  'paid booking cannot be cancelled': 'Оплаченное участие отменить нельзя.',
};

export default function CancelBookingButton({ booking, event, now, disabled = false, refreshSession, onCancelled, onRefresh }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef(null);
  const active = useRef(false);
  const inFlight = useRef(false);
  const available = canCancelBooking(booking, event, now);
  const label = booking.status === 'confirmed' ? 'Отменить участие' : 'Отменить заявку';
  const titleId = `cancel-booking-${booking.id}`;

  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, [open]);

  function close() {
    if (!inFlight.current) setOpen(false);
  }

  async function confirm() {
    if (inFlight.current || disabled) return;
    if (!canCancelBooking(booking, event)) {
      setError('Отмена недоступна. Проверьте время начала и условия мероприятия.');
      return;
    }
    inFlight.current = true;
    setSaving(true);
    setError('');
    try {
      await cancelBooking(booking.id);
      if (!active.current) return;
      setOpen(false);
      onCancelled(booking);
    } catch (err) {
      if (!active.current) return;
      if (err.status === 401) await refreshSession();
      if (!active.current) return;
      setError(errors[getErrorMessage(err)] || getRequestError(err, 'Не удалось отменить заявку. Попробуйте ещё раз.'));
      if (err.status === 404 || err.status === 409) onRefresh();
    } finally {
      inFlight.current = false;
      if (active.current) setSaving(false);
    }
  }

  return <>
    {available && <button className="secondary-button danger" type="button" disabled={disabled || saving} aria-label={`${label}: ${event.title}`} onClick={() => { setError(''); setOpen(true); }}><X size={16} />{label}</button>}
    {open && <dialog ref={dialog} className="create-panel create-event-dialog" aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); close(); }}>
      <button className="icon-button panel-close" type="button" disabled={saving} onClick={close} aria-label="Закрыть подтверждение"><X size={20} /></button>
      <span className="eyebrow">Запись на мероприятие</span>
      <h2 id={titleId}>{label}?</h2>
      <p>Ваша заявка на мероприятие «{event.title}» будет удалена.{booking.status === 'confirmed' && ' Занятое вами место освободится.'}</p>
      {error && <div className="error-message" role="alert">{error}</div>}
      <footer className="event-management-actions">
        <button className="secondary-button" type="button" disabled={saving} onClick={close}>Оставить заявку</button>
        <button className="secondary-button danger" type="button" disabled={disabled || saving || !available} onClick={confirm}>{saving ? 'Отменяем…' : 'Подтвердить отмену'}</button>
      </footer>
    </dialog>}
  </>;
}
