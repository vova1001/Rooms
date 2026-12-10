import { useEffect, useState } from 'react';
import { getRooms } from '../api/http';
import { normalizeRoom } from '../utils/rooms';
import { getRequestError } from '../utils/requestErrors';

let roomCache = null;

export default function useRoomSearch(query, userId, refreshSession) {
  const search = query.trim();
  const [result, setResult] = useState(() => roomCache?.query === search && roomCache.userId === userId ? roomCache : null);
  const [request, setRequest] = useState(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const update = () => { if (document.visibilityState === 'visible') setRetry((value) => value + 1); };
    const timer = window.setInterval(update, 30000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); document.removeEventListener('visibilitychange', update); };
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setRequest({ userId, query: search, loading: true, error: '' });
    const timer = window.setTimeout(async () => {
      try {
        const data = await getRooms(search, { signal: controller.signal });
        if (!active) return;
        if (!Array.isArray(data)) throw new Error('Invalid rooms response');
        const next = { userId, query: search, items: data.map(normalizeRoom) };
        roomCache = next;
        setResult(next);
      } catch (err) {
        if (!active) return;
        if (err.status === 401) await refreshSession();
        if (active) setRequest((current) => ({ ...current, error: getRequestError(err, 'Не удалось загрузить комнаты. Попробуйте ещё раз.') }));
      } finally {
        if (active) setRequest((current) => ({ ...current, loading: false }));
      }
    }, search ? 300 : 0);
    return () => { active = false; window.clearTimeout(timer); controller.abort(); };
  }, [search, userId, refreshSession, retry]);

  const currentResult = result?.query === search && result.userId === userId;
  const currentRequest = request?.query === search && request.userId === userId;
  return {
    rooms: currentResult ? result.items : [],
    loading: !currentRequest || request.loading,
    error: currentRequest ? request.error : '',
    reload: () => setRetry((value) => value + 1),
  };
}
