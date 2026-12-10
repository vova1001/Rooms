import { ArrowLeft, LockKeyhole } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { unlockRoom } from '../api/http';
import Logo from '../components/Logo';
import RoomExperience from '../components/RoomExperience';
import { useGatewayJoin } from '../hooks/useGatewayJoin';
import { getStoredUser } from '../utils/session';
import { checkRoomEntry } from '../utils/roomAccess';
import { getErrorMessage, getRequestError } from '../utils/requestErrors';

function RoomLoadingScreen({ startedAt, onLeave, children }) {
  const [visible, setVisible] = useState(() => Date.now() - startedAt >= 250);
  useEffect(() => {
    const remaining = 250 - (Date.now() - startedAt);
    if (remaining <= 0) { setVisible(true); return; }
    setVisible(false);
    const timer = window.setTimeout(() => setVisible(true), remaining);
    return () => window.clearTimeout(timer);
  }, [startedAt]);
  if (!visible) return <div className="room-transition" aria-busy="true" aria-label="Загружаем комнату" />;
  return <RoomEntryLayout onLeave={onLeave} loading>{children}</RoomEntryLayout>;
}

function ConnectedRoom({ room, user, refreshSession, onLeave, onRetry, onPrivacyChange, onAccessRequired, startedAt }) {
  const { connection, status, error, chat } = useGatewayJoin({ roomId: room.id, user });
  const accessRevoked = useRef(false);
  if (status === 'denied') accessRevoked.current = true;
  const leaveConnectedRoom = useCallback(() => {
    if (!accessRevoked.current) onLeave();
  }, [onLeave]);
  useEffect(() => {
    if (status !== 'error' && status !== 'closed') return;
    let active = true;
    let checking = false;
    async function recheck() {
      if (!active || checking) return;
      checking = true;
      try {
        const result = await checkRoomEntry(room.id);
        if (active && result.stage !== 'allowed') {
          accessRevoked.current = true;
          onAccessRequired(result);
        }
      } catch {} finally { checking = false; }
    }
    recheck();
    if (!connection) return () => { active = false; };
    const timer = window.setInterval(recheck, 30000);
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', recheck); document.removeEventListener('visibilitychange', recheck); };
  }, [status, connection, room.id, onAccessRequired]);
  if (status === 'denied') return <RoomEntryLayout onLeave={onLeave}>
    <LockKeyhole size={28} />
    <span className="eyebrow">Доступ ограничен</span>
    <h1>{room.name}</h1>
    <p role="alert">{error}</p>
    <div className="room-entry-actions">
      <Link className="primary-button" to="/profile">Мои мероприятия</Link>
      <button className="secondary-button" type="button" onClick={onRetry}>Проверить доступ</button>
    </div>
  </RoomEntryLayout>;
  if (connection) return <RoomExperience room={room} user={user} connection={connection} chat={chat} onLeave={leaveConnectedRoom} refreshSession={refreshSession} onPrivacyChange={onPrivacyChange} />;
  const Layout = error || status === 'closed' ? RoomEntryLayout : RoomLoadingScreen;
  return <Layout onLeave={onLeave} startedAt={startedAt}>
    <div className="signal-animation"><span /><span /><span /></div>
    <span className="eyebrow">{status === 'error' ? 'Ошибка подключения' : 'Подключение'}</span>
    <h1>{room.name}</h1>
    <p>{error || 'Связываемся с Gateway и готовим голосовой канал…'}</p>
    {(error || status === 'closed') && <button className="secondary-button" onClick={onRetry} type="button">Проверить доступ и повторить</button>}
  </Layout>;
}

function RoomEntryLayout({ onLeave, children, loading = false }) {
  return <div className={`connecting-page${loading ? ' is-loading' : ''}`}><header><Logo /></header>
    <button className="back-link" onClick={onLeave} type="button"><ArrowLeft size={18} /> Назад к комнатам</button>
    <main className="connecting-card">{children}</main>
  </div>;
}

function RoomEntry({ roomId, refreshSession }) {
  const navigate = useNavigate();
  const user = getStoredUser();
  const [room, setRoom] = useState(null);
  const [stage, setStage] = useState('loading');
  const [error, setError] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const active = useRef(false);
  const inFlight = useRef(false);
  const version = useRef(0);
  const checking = useRef(null);
  const startedAt = useRef(Date.now());
  const requireAccess = useCallback(({ room, stage }) => {
    version.current++;
    setRoom(room);
    setStage(stage);
    setPassword('');
    setError(stage === 'missing' ? 'Комната не найдена.' : '');
  }, []);
  const leave = () => navigate('/');
  const load = useCallback(async (background = false) => {
    if (background && (inFlight.current || checking.current !== null)) return;
    if (!background) { startedAt.current = Date.now(); setStage('loading'); setError(''); }
    const current = ++version.current;
    checking.current = current;
    try {
      const { room: found, stage: nextStage } = await checkRoomEntry(roomId);
      if (!active.current || current !== version.current) return;
      if (!found) { setStage('missing'); setError('Комната не найдена.'); return; }
      setRoom(found);
      setStage(nextStage);
      if (nextStage !== 'code') setPassword('');
      setError('');
    } catch (err) {
      if (!active.current || current !== version.current) return;
      if (err.status === 401) await refreshSession();
      if (active.current && current === version.current) {
        if (err.status === 404) setStage('missing');
        else if (!background) setStage('error');
        setError(err.status === 404 ? 'Комната не найдена.' : getRequestError(err, 'Не удалось проверить доступ к комнате. Попробуйте ещё раз.'));
      }
    } finally {
      if (checking.current === current) checking.current = null;
    }
  }, [roomId, refreshSession]);
  useEffect(() => {
    active.current = true;
    load();
    return () => { active.current = false; version.current++; };
  }, [load]);
  useEffect(() => {
    if (stage !== 'code' && stage !== 'event') return;
    const update = () => { if (document.visibilityState === 'visible') load(true); };
    const timer = window.setInterval(update, 30000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); document.removeEventListener('visibilitychange', update); };
  }, [stage, load]);
  async function submit(event) {
    event.preventDefault();
    if (!password || inFlight.current || stage !== 'code') return;
    inFlight.current = true;
    version.current++;
    setSaving(true);
    setError('');
    try {
      await unlockRoom(roomId, password);
      if (!active.current) return;
      setPassword('');
      await load();
    } catch (err) {
      if (!active.current) return;
      if (err.status === 401) await refreshSession();
      if (!active.current) return;
      if (getErrorMessage(err) === 'event access required') {
        setStage('event');
        setPassword('');
        return;
      }
      if (err.status === 404) setStage('missing');
      setError(getErrorMessage(err) === 'invalid room code' ? 'Неверный код комнаты.' : err.status === 429 ? 'Слишком много попыток. Подождите и попробуйте позже.' : err.status === 404 ? 'Комната не найдена.' : getRequestError(err, 'Не удалось проверить код. Попробуйте ещё раз.'));
    } finally {
      inFlight.current = false;
      if (active.current) setSaving(false);
    }
  }
  if (stage === 'allowed') return <ConnectedRoom room={room} user={user} refreshSession={refreshSession} onLeave={leave} onRetry={() => load()} onAccessRequired={requireAccess} startedAt={startedAt.current} onPrivacyChange={(isPrivate) => setRoom((current) => ({ ...current, isPrivate }))} />;
  if (stage === 'loading') return <RoomLoadingScreen startedAt={startedAt.current} onLeave={leave}><div className="loader" /><h1>Проверяем доступ</h1></RoomLoadingScreen>;
  return <RoomEntryLayout onLeave={leave}>
    <>
      {stage === 'code' && <LockKeyhole size={28} />}
      <h1>{room?.name || 'Вход в комнату'}</h1>
      {stage === 'event' && <>
        <span className="eyebrow">Идёт мероприятие</span>
        <p>Сейчас в комнату могут войти только организатор и участники с подтверждённой записью. Код комнаты не даёт доступ к мероприятию.</p>
        <p>После окончания мероприятия снова будут действовать обычные правила входа.</p>
        <div className="room-entry-actions">
          <Link className="primary-button" to="/profile">Мои мероприятия</Link>
          <button className="secondary-button" type="button" onClick={() => load()}>Проверить доступ</button>
        </div>
      </>}
      {stage === 'code' && <><p>Это закрытая комната. Введите код, который вам передал организатор.</p>
        <form className="room-unlock-form" onSubmit={submit}>
          <label htmlFor="room-access-code">Код комнаты</label>
          <input id="room-access-code" type="password" autoComplete="off" value={password} onChange={(event) => setPassword(event.target.value)} disabled={saving} required aria-describedby={error ? 'room-access-error' : undefined} />
          <button className="primary-button full" type="submit" disabled={saving || !password}>{saving ? 'Проверяем…' : 'Войти в комнату'}</button>
        </form></>}
      {error && <p id="room-access-error" className="error-message" role="alert">{error}</p>}
      {stage === 'error' && <button className="secondary-button" onClick={() => load()} type="button">Попробовать снова</button>}
    </>
  </RoomEntryLayout>;
}

export default function RoomPage({ refreshSession }) {
  const { roomId } = useParams();
  return <RoomEntry key={roomId} roomId={roomId} refreshSession={refreshSession} />;
}
