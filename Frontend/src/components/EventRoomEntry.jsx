import { LogIn } from 'lucide-react';
import { Link } from 'react-router-dom';
import { canEnterEvent } from '../utils/eventAccess';

export default function EventRoomEntry({ event, booking, isOrganizer = false, now, disabled = false }) {
  if (disabled || !canEnterEvent(event, booking, isOrganizer, now)) return null;
  return <Link className="primary-button event-room-entry" to={`/rooms/${encodeURIComponent(event.room.id)}`} onClick={(click) => {
    if (!canEnterEvent(event, booking, isOrganizer)) click.preventDefault();
  }}><LogIn size={16} />Войти в комнату</Link>;
}
