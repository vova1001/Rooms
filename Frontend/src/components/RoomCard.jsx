import { ArrowUpRight, LockKeyhole, Radio } from 'lucide-react';
import Avatar from './Avatar';

export default function RoomCard({ room, onJoin }) {
  const visibleUsers = room.users.slice(0, 4);
  const extra = Math.max(0, room.users.length - visibleUsers.length);

  return (
    <button className="room-card" onClick={() => onJoin(room)} type="button">
      <div className="room-card-top">
        <span className="live-dot">{room.isPrivate ? <><LockKeyhole size={14} />{room.hasAccess ? 'Закрытая' : 'Доступ ограничен'}</> : <><Radio size={14} /> live</>}</span>
        <ArrowUpRight size={20} className="room-arrow" />
      </div>
      <div>
        <h3>{room.name}</h3>
        <p>{room.users.length ? `${room.users.length} в эфире` : 'Пока никого'}</p>
      </div>
      <div className="room-card-bottom">
        <div className="avatar-stack" aria-label="Участники комнаты">
          {visibleUsers.map((user) => (
            <Avatar key={user.id} name={user.username} src={user.avatar} size="sm" />
          ))}
          {extra > 0 && <span className="avatar avatar-sm avatar-more">+{extra}</span>}
        </div>
        <span className="room-entry-label">{room.hasAccess || !room.isPrivate ? 'Войти в комнату' : 'Проверить доступ'}</span>
      </div>
    </button>
  );
}
