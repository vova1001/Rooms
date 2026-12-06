export function getErrorMessage(error) {
  const message = typeof error?.data === 'string' ? error.data : error?.message;
  return typeof message === 'string' ? message.trim() : '';
}

export function getRequestError(error, fallback = 'Не удалось выполнить запрос. Попробуйте ещё раз.') {
  if (error instanceof TypeError && !error.status) {
    return 'Не удалось связаться с сервером. Проверьте подключение и попробуйте снова.';
  }
  if (error?.status === 401) return 'Сессия истекла. Войдите снова.';
  if (error?.status === 403) return 'У вас нет прав для выполнения этого действия.';
  if (error?.status === 429) return 'Слишком много запросов. Подождите немного и попробуйте снова.';
  if (error?.status >= 500 && error.status < 600) return 'Сервер временно недоступен. Попробуйте ещё раз позже.';
  return fallback;
}
