import { getErrorMessage, getRequestError } from './requestErrors.js';

const validationErrors = {
  'username must be 1-50 characters': 'Имя — от 1 до 50 символов.',
  'username contains invalid characters': 'В имени есть недопустимые символы.',
  'bio must be at most 500 characters': 'Текст «О себе» — не больше 500 символов.',
  'bio contains invalid characters': 'В тексте «О себе» есть недопустимые символы.',
};

export function getProfileError(error, fallback) {
  const message = getErrorMessage(error).replace(/^validation error:\s*/i, '');
  if (error?.status === 400 && Object.hasOwn(validationErrors, message)) return validationErrors[message];
  return getRequestError(error, fallback);
}

export function getRegistrationError(error) {
  if (error?.status === 401 || (error?.status === 400 && getErrorMessage(error) === 'get reg session in s: get reg session: redis: nil')) {
    return 'Время регистрации истекло. Войдите по почте ещё раз.';
  }
  return getProfileError(error, 'Не удалось завершить регистрацию. Попробуйте ещё раз.');
}

export function getAvatarUnlockError(error) {
  if (error?.status === 401 && getErrorMessage(error) === 'invalid code') return 'Неверный код доступа к аватарам.';
  return getRequestError(error, 'Не удалось открыть аватары. Попробуйте ещё раз.');
}
