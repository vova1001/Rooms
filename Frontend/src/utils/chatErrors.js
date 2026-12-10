const chatErrors = {
  'message rate limit exceeded': 'Слишком много сообщений. Подождите пару секунд.',
  'Слишком много сообщений. Подождите пару секунд.': 'Слишком много сообщений. Подождите пару секунд.',
  'failed to load history': 'Не удалось загрузить историю сообщений. Попробуйте ещё раз.',
};

export function getChatError(message) {
  return Object.hasOwn(chatErrors, message) ? chatErrors[message] : 'Не удалось выполнить действие в чате. Попробуйте ещё раз.';
}

export function getRoomConnectionError(message) {
  if (message === 'event access required') return 'Сервер закрыл доступ к комнате. Во время мероприятия вход доступен только организатору и участникам с подтверждённой записью.';
  if (message === 'room not found') return 'Комната больше недоступна.';
  if (message === 'room code required') return 'Для входа в эту комнату нужен код.';
  if (message === 'unauthorized') return 'Сессия истекла. Войдите снова.';
  return 'Не удалось подключиться к комнате. Проверьте соединение и повторите попытку.';
}
