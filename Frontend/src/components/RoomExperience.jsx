import { LiveKitRoom, RoomAudioRenderer, useLocalParticipant, useParticipants } from '@livekit/components-react';
import { LogOut, MessageSquare } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import useRoomScreenShare from '../hooks/useRoomScreenShare';
import useRoomPresenceSound from '../hooks/useRoomPresenceSound';
import ChatPanel from './ChatPanel';
import RoomEvents from './RoomEvents';
import RoomPrivacySettings from './RoomPrivacySettings';
import Logo from './Logo';
import RoomStage from './room/RoomStage';
import RoomControls from './room/RoomControls';

function RoomInterior({ room, user, chat, onLeave, refreshSession, onPrivacyChange }) {
  const [eventsOpen, setEventsOpen] = useState(false);
  const participants = useParticipants();

  // --- чат ---
  const [isChatOpen, setIsChatOpen] = useState(false);
  // Время последнего сообщения, которое пользователь уже видел.
  const [lastReadAt, setLastReadAt] = useState(0);
  const lastMessage = chat.messages[chat.messages.length - 1];
  const lastMessageAt = lastMessage ? new Date(lastMessage.created_at).getTime() : 0;

  useEffect(() => {
    if (isChatOpen) setLastReadAt(lastMessageAt);
  }, [isChatOpen, lastMessageAt]);

  // Первая история при входе — считаем прочитанной, бейдж только для новых.
  const historyLoadedRef = useRef(false);
  useEffect(() => {
    if (!historyLoadedRef.current && lastMessageAt) {
      historyLoadedRef.current = true;
      setLastReadAt(lastMessageAt);
    }
  }, [lastMessageAt]);

  const unreadCount = isChatOpen
    ? 0
    : chat.messages.filter(
        (msg) => msg.user_id !== user.id && new Date(msg.created_at).getTime() > lastReadAt,
      ).length;
  const { isMicrophoneEnabled, isScreenShareEnabled, localParticipant } = useLocalParticipant();
  const screen = useRoomScreenShare(isScreenShareEnabled, localParticipant);
  useRoomPresenceSound();

  return (
    <div className={`room-space room-with-events ${isChatOpen && !eventsOpen ? 'chat-open' : ''}`}>
      <header className="room-header">
        <button className="room-home-link" type="button" onClick={onLeave} aria-label="На главную"><Logo /></button>
        <div className="room-heading">
            <span className="eyebrow">{room.isPrivate ? 'Закрытая комната' : 'Голосовая комната'}</span>
            <h1>{room.name}</h1>
        </div>

        <div className="room-header-actions">
          {room.ownerId === user?.id && <RoomPrivacySettings room={room} refreshSession={refreshSession} onSaved={onPrivacyChange} />}
          <button
            className={`secondary-button chat-toggle ${isChatOpen ? 'is-active' : ''}`}
            onClick={() => { setEventsOpen(false); setIsChatOpen((value) => !value); }}
            type="button"
            aria-label="Чат комнаты"
          >
            <MessageSquare size={17} />
            Чат
            {unreadCount > 0 && (
              <span className="chat-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
            )}
          </button>

          <button
            className="secondary-button danger"
            onClick={onLeave}
            type="button"
          >
            <LogOut size={17} />
            Выйти
          </button>
        </div>
      </header>

      <nav className="home-tabs room-tabs" aria-label="Разделы комнаты">
        <button type="button" className={!eventsOpen ? 'is-active' : ''} aria-pressed={!eventsOpen} onClick={() => setEventsOpen(false)}>Голосовая комната</button>
        <button type="button" className={eventsOpen ? 'is-active' : ''} aria-pressed={eventsOpen} onClick={() => { setEventsOpen(true); setIsChatOpen(false); }}>Мероприятия комнаты</button>
      </nav>
      {eventsOpen && <RoomEvents room={room} user={user} refreshSession={refreshSession} />}

      <ChatPanel
        chat={chat}
        user={user}
        open={isChatOpen && !eventsOpen}
        onClose={() => setIsChatOpen(false)}
        title={room.name}
        online={participants.length}
      />

      <RoomStage
        eventsOpen={eventsOpen}
        participants={participants}
        user={user}
        screen={screen}
        isScreenShareEnabled={isScreenShareEnabled}
      />

      <RoomControls
        user={user}
        isMicrophoneEnabled={isMicrophoneEnabled}
        isScreenShareEnabled={isScreenShareEnabled}
      />

      <RoomAudioRenderer />
    </div>
  );
}

export default function RoomExperience({
  room,
  user,
  connection,
  chat,
  onLeave,
  refreshSession,
  onPrivacyChange,
}) {
  return (
    <LiveKitRoom
      serverUrl={connection.url}
      token={connection.token}
      connect
      audio={false}
      video={false}
      options={{ webAudioMix: true }}
      className="livekit-root"
      onDisconnected={onLeave}
    >
      <RoomInterior
        onPrivacyChange={onPrivacyChange}
        refreshSession={refreshSession}
        room={room}
        user={user}
        chat={chat}
        onLeave={onLeave}
      />
    </LiveKitRoom>
  );
}
