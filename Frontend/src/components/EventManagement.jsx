import { useEffect, useRef, useState } from 'react';
import { PencilLine, Trash2, X } from 'lucide-react';
import { deleteEvent, updateEvent } from '../api/http';
import CreateEventPanel from './CreateEventPanel';
import { getEventError } from '../utils/events';

function DeleteEventDialog({ event, saving, error, onClose, onConfirm }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} className="create-panel create-event-dialog" aria-labelledby="delete-event-title" onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}>
    <button className="icon-button panel-close" type="button" disabled={saving} onClick={onClose} aria-label="Закрыть подтверждение"><X size={20} /></button>
    <span className="eyebrow">Удаление встречи</span><h2 id="delete-event-title">Удалить мероприятие?</h2>
    <p>Мероприятие «{event.title}» и все заявки на него будут удалены без возможности восстановления.</p>
    {error && <div className="error-message" role="alert">{error}</div>}
    <div className="event-management-actions"><button className="secondary-button" type="button" disabled={saving} onClick={onClose}>Оставить</button><button className="secondary-button danger" type="button" disabled={saving} onClick={onConfirm}><Trash2 size={16} />{saving ? 'Удаляем…' : 'Удалить'}</button></div>
  </dialog>;
}

export default function EventManagement({ event, now, disabled, busyWithBookings, refreshSession, onChange, onBusyChange }) {
  const [mode, setMode] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const active = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const canEdit = event.status === 'active' && Date.parse(event.starts_at) > now;
  const close = () => { if (!inFlight.current) setMode(null); };
  async function submit(fields) {
    if (inFlight.current || busyWithBookings) return;
    const editing = mode === 'edit';
    if (editing && Date.parse(event.starts_at) <= Date.now()) { setError('Мероприятие уже началось. Редактирование закрыто.'); return; }
    inFlight.current = true;
    setSaving(true);
    setError('');
    onBusyChange(true);
    try {
      const updated = editing ? await updateEvent(event.id, fields) : await deleteEvent(event.id);
      if (!active.current) return;
      setMode(null);
      await onChange(editing ? updated : null);
    } catch (err) {
      if (!active.current) return;
      if (err.status === 401) await refreshSession();
      if (active.current) {
        const fallback = err.status === 400 ? 'Сервер отклонил данные. Проверьте поля и время мероприятия.' : editing ? 'Не удалось сохранить изменения. Проверьте соединение и попробуйте снова.' : 'Не удалось удалить мероприятие. Проверьте соединение и попробуйте снова.';
        setError(err.status === 404 ? 'Мероприятие не найдено или у вас нет прав на изменение.' : getEventError(err, fallback));
      }
    } finally {
      inFlight.current = false;
      onBusyChange(false);
      if (active.current) setSaving(false);
    }
  }
  return <>
    <div className="event-management-actions">
      {canEdit && <button className="secondary-button" type="button" disabled={disabled || busyWithBookings || saving} onClick={() => { setError(''); setMode('edit'); }}><PencilLine size={16} />Изменить</button>}
      <button className="secondary-button danger" type="button" disabled={disabled || busyWithBookings || saving} onClick={() => { setError(''); setMode('delete'); }}><Trash2 size={16} />Удалить</button>
    </div>
    {mode === 'edit' && <CreateEventPanel key={event.id} room={event.room} initialEvent={event} saving={saving} error={error} onClose={close} onSubmit={submit} />}
    {mode === 'delete' && <DeleteEventDialog event={event} saving={saving} error={error} onClose={close} onConfirm={() => submit()} />}
  </>;
}
