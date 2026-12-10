import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { getOwnerBalance } from '../api/http';
import { getRequestError } from '../utils/requestErrors';

export default function ProfileBalance({ refreshSession }) {
  const [balance, setBalance] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const active = useRef(false);
  const inFlight = useRef(null);

  const reload = useCallback(async () => {
    if (!active.current || inFlight.current) return;
    const request = {};
    inFlight.current = request;
    const isCurrent = () => active.current && inFlight.current === request;
    setLoading(true);
    setError('');
    try {
      const data = await getOwnerBalance();
      if (!Number.isSafeInteger(data?.total_minor) || data.total_minor < 0 || typeof data.currency !== 'string') {
        throw new Error('Invalid balance response');
      }
      const amount = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: data.currency }).format(data.total_minor / 100);
      if (isCurrent()) setBalance(amount);
    } catch (err) {
      if (!isCurrent()) return;
      if (err.status === 401) await refreshSession();
      if (isCurrent()) setError(getRequestError(err, 'Не удалось загрузить баланс. Попробуйте ещё раз.'));
    } finally {
      if (inFlight.current === request) {
        inFlight.current = null;
        if (active.current) setLoading(false);
      }
    }
  }, [refreshSession]);

  useEffect(() => {
    active.current = true;
    reload();
    const update = () => { if (document.visibilityState === 'visible') reload(); };
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    const timer = window.setInterval(update, 30000);
    return () => {
      active.current = false;
      inFlight.current = null;
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
      window.clearInterval(timer);
    };
  }, [reload]);

  return (
    <section className="profile-panel profile-balance" aria-labelledby="organizer-balance-title" aria-busy={loading}>
      <header className="profile-panel-head">
        <div><h2 id="organizer-balance-title">Баланс организатора</h2><p>Тестовые поступления от покупок участия в ваших мероприятиях.</p></div>
        <button className="icon-button" type="button" aria-label="Обновить баланс организатора" title="Обновить баланс" disabled={loading} onClick={reload}><RefreshCw size={17} className={loading ? 'spin' : ''} /></button>
      </header>
      {balance !== null ? <p className="profile-balance-amount" role="status">{balance}</p>
        : loading && <div className="profile-balance-loading" role="status"><div className="loader" /><span>Загружаем баланс…</span></div>}
      {error && <div className="error-message" role="alert">{error}</div>}
    </section>
  );
}
