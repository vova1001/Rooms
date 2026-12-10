import { Plus, RefreshCw, Search } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createRoom } from '../api/http';
import CreateRoomPanel from '../components/CreateRoomPanel';
import RoomCard from '../components/RoomCard';
import Sidebar from '../components/Sidebar';
import { getStoredUser } from '../utils/session';
import { normalizeRoom } from '../utils/rooms';
import { useSearchParams } from 'react-router-dom';
import EventsPanel from '../components/EventsPanel';
import useRoomSearch from '../hooks/useRoomSearch';
import { getRequestError } from '../utils/requestErrors';

export default function HomePage({ refreshSession }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const eventsOpen = searchParams.get('tab') === 'events';
  const user = getStoredUser();
  const [query, setQuery] = useState('');
  const { rooms, loading, error, reload } = useRoomSearch(query, user?.id, refreshSession);
  const hasQuery = Boolean(query.trim());
  const [creating, setCreating] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [createError, setCreateError] = useState('');

  async function handleUnauthorized(err) {
    if (err?.status !== 401) return false;
    const next = await refreshSession();
    if (next.status !== 'authorized') {
      navigate(next.status === 'registration' ? '/complete-profile' : '/welcome', { replace: true });
    }
    return true;
  }

  function joinRoom(room) {
    sessionStorage.setItem(`room:${room.id}`, JSON.stringify(room));
    navigate(`/rooms/${room.id}`);
  }

  async function handleCreate(name) {
    setCreating(true);
    setCreateError('');
    try {
      const created = normalizeRoom(await createRoom(name, user?.id));
      setPanelOpen(false);
      joinRoom(created);
      return true;
    } catch (err) {
      if (!(await handleUnauthorized(err))) setCreateError(getRequestError(err, 'Не удалось создать комнату. Попробуйте ещё раз.'));
      return false;
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="app-shell">
      <Sidebar />

      <main className="home-main">
        <header className="home-header">
          <div>
            <span className="eyebrow">{eventsOpen ? 'Календарь встреч' : 'Комнаты для общения'}</span>
            <h1>{eventsOpen ? 'Что в планах?' : 'Куда зайдём?'}</h1>
          </div>
          {!eventsOpen && <button className="primary-button" onClick={() => setPanelOpen(true)} type="button">
            <Plus size={18} /> Создать комнату
          </button>}
        </header>

        {eventsOpen ? <EventsPanel refreshSession={refreshSession} /> : <>
        <section className="toolbar">
          <label className="search-box">
            <Search size={19} />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Поиск комнат" aria-label="Поиск комнат" />
          </label>
          <button className="icon-button" onClick={reload} type="button" aria-label="Обновить список комнат" disabled={loading}>
            <RefreshCw size={19} className={loading ? 'spin' : ''} />
          </button>
        </section>

        {(error || createError) && <div className="error-banner room-search-error" role="alert">{error || createError}</div>}

        <section className="room-grid" aria-busy={loading}>
          {rooms.map((room) => (
            <RoomCard key={room.id} room={room} onJoin={joinRoom} />
          ))}
        </section>

        {loading && !rooms.length && <div className="empty-state room-list-loading" role="status"><div className="loader" /><h2>Ищем комнаты</h2></div>}
        {!loading && !error && !rooms.length && (
          <div className="empty-state">
            <span className="empty-icon"><Plus size={25} /></span>
            <h2>{hasQuery ? 'Ничего не найдено' : 'Пока здесь тихо'}</h2>
            <p>{hasQuery ? 'Попробуйте другое название.' : 'Создайте первую комнату и пригласите людей.'}</p>
            {!hasQuery && <button className="secondary-button" onClick={() => setPanelOpen(true)} type="button">Создать комнату</button>}
          </div>
        )}
        </>}
      </main>

      <CreateRoomPanel open={panelOpen} onClose={() => setPanelOpen(false)} onSubmit={handleCreate} loading={creating} />
    </div>
  );
}
