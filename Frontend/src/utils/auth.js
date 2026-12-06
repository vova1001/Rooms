import { getErrorMessage, getRequestError } from './requestErrors.js';

function minutesText(minutes) {
  const lastTwo = minutes % 100;
  const last = minutes % 10;
  const word = lastTwo >= 11 && lastTwo <= 14 ? 'минут' : last === 1 ? 'минуту' : last >= 2 && last <= 4 ? 'минуты' : 'минут';
  return `${minutes} ${word}`;
}

export function getEmailSendError(error) {
  const message = getErrorMessage(error);
  if (error?.status === 429) {
    const seconds = error.data?.retry_after;
    if (Number.isFinite(seconds) && seconds > 0) {
      return `Слишком много запросов. Повторите через ${minutesText(Math.ceil(seconds / 60))}.`;
    }
    const match = /через (\d+) минут(?:у|ы)?(?=[\s.!?,;:]|$)/iu.exec(message);
    if (match && Number.isFinite(Number(match[1])) && Number(match[1]) > 0) {
      return `Слишком много запросов. Повторите через ${minutesText(Number(match[1]))}.`;
    }
  }
  if (error?.status === 400 && /err validate email:/i.test(message)) {
    return /email too long/i.test(message) ? 'Адрес электронной почты не должен быть длиннее 254 символов.' : 'Введите корректный адрес электронной почты.';
  }
  if (error?.status === 400 && /err send code:/i.test(message)) {
    return 'Не удалось отправить письмо с кодом. Попробуйте ещё раз позже.';
  }
  return getRequestError(error, 'Не удалось отправить код. Попробуйте ещё раз позже.');
}

export function getCodeVerificationError(error) {
  const message = getErrorMessage(error);
  if (/TooManyVerifyAttempts/i.test(message) || error?.status === 429) {
    return 'Слишком много попыток. Подождите 5 минут и попробуйте снова.';
  }
  if (/err verify code:/i.test(message)) {
    return 'Неверный код.';
  }
  if (/err get old hash:.*redis: nil/i.test(message)) {
    return 'Код истёк или уже использован. Запросите новый код.';
  }
  return getRequestError(error, 'Не удалось подтвердить код. Попробуйте ещё раз или запросите новый код.');
}

export function isInvalidOrExpiredCode(error) {
  const message = getErrorMessage(error);
  return /err verify code:|err get old hash:.*redis: nil/i.test(message);
}
