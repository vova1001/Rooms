function minutesText(minutes) {
  const lastTwo = minutes % 100;
  const last = minutes % 10;
  const word = lastTwo >= 11 && lastTwo <= 14 ? 'минут' : last === 1 ? 'минуту' : last >= 2 && last <= 4 ? 'минуты' : 'минут';
  return `${minutes} ${word}`;
}

export function getEmailSendError(error) {
  const seconds = error.data?.retry_after;
  if (error.status === 429 && Number.isFinite(seconds) && seconds > 0) {
    return `Слишком много запросов. Повторите через ${minutesText(Math.ceil(seconds / 60))}.`;
  }
  return (error.message || 'Не удалось отправить код. Попробуйте ещё раз.').replace(/через (\d+) минут(?:у|ы)?(?=[\s.!?,;:]|$)/gu, (_, minutes) => `через ${minutesText(Number(minutes))}`);
}

export function getCodeVerificationError(error) {
  const message = typeof error.data === 'string' ? error.data.trim() : error.message || '';
  if (/TooManyVerifyAttempts/i.test(message) || error.status === 429) {
    return 'Слишком много попыток. Подождите 5 минут и попробуйте снова.';
  }
  if (/err verify code:/i.test(message)) {
    return 'Неверный код.';
  }
  if (/err get old hash:.*redis: nil/i.test(message)) {
    return 'Код истёк или уже использован. Запросите новый код.';
  }
  if (error instanceof TypeError && !error.status) {
    return 'Не удалось связаться с сервером. Проверьте подключение и попробуйте снова.';
  }
  return 'Не удалось подтвердить код. Попробуйте ещё раз или запросите новый код.';
}

export function isInvalidOrExpiredCode(error) {
  const message = typeof error.data === 'string' ? error.data.trim() : error.message || '';
  return /err verify code:|err get old hash:.*redis: nil/i.test(message);
}
