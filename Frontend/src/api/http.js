export const API_URL = import.meta.env.VITE_API_URL || 'https://api.hushh.site';

export function resolveApiAsset(url = '') {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  return `${API_URL}${url.startsWith('/') ? '' : '/'}${url}`;
}

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

async function request(path, options = {}) {

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    const message = typeof data === 'string'
      ? data.trim() || `HTTP ${response.status}`
      : data?.message || data?.error || `HTTP ${response.status}`;
    throw new ApiError(message, response.status, data);
  }

  return data;
}

export async function getSession() {
  try {
    return await request('/auth/session');
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return { status: 'unauthorized' };
    }
    throw error;
  }
}

export function logout() {
  return request('/auth/logout', { method: 'POST' });
}

export function sendEmailCode(email) {
  return request('/auth/email/send-code', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim() }),
  });
}

export function verifyEmailCode(email, code) {
  return request('/auth/email/verify-code', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), code: code.trim() }),
  });
}

export function getAvatars() {
  return request('/avatars');
}

export function unlockAvatars(code) {
  return request('/avatars/unlock', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export function completeProfile(username, avatar) {
  return request('/create-user', {
    method: 'POST',
    body: JSON.stringify({
      username: username.trim(),
      avatar: avatar || '',
    }),
  });
}

export function getProfile() {
  return request('/profile');
}

export function getOwnerBalance() {
  return request('/profile/balance');
}

// Отправляет только изменённые поля: { username?, bio? }
export function updateProfile(fields) {
  return request('/profile', {
    method: 'PATCH',
    body: JSON.stringify(fields),
  });
}

export function getRooms(query = '', { signal } = {}) {
  const search = query.trim();
  const params = new URLSearchParams();
  if (search) params.set('q', search);
  return request(`/rooms${params.size ? `?${params}` : ''}`, { signal });
}

export function getRoomAvailability(roomId, date, timeZone) {
  const params = new URLSearchParams({ date, time_zone: timeZone });
  return request(`/rooms/${encodeURIComponent(roomId)}/availability?${params}`);
}

export function unlockRoom(roomId, password) {
  return request(`/rooms/${encodeURIComponent(roomId)}/unlock`, {
    method: 'POST', body: JSON.stringify({ password }),
  });
}

export function updateRoomPrivacy(roomId, isPrivate, password) {
  return request(`/rooms/${encodeURIComponent(roomId)}/privacy`, {
    method: 'PATCH', body: JSON.stringify({ is_private: isPrivate, ...(isPrivate ? { password } : {}) }),
  });
}

export function createEvent(roomId, fields) {
  return request(`/rooms/${encodeURIComponent(roomId)}/events`, {
    method: 'POST',
    body: JSON.stringify(fields),
  });
}

export function getMyBookings() {
  return request('/profile/bookings');
}

export function updateEvent(eventId, fields) {
  return request(`/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH', body: JSON.stringify(fields),
  });
}

export function deleteEvent(eventId) {
  return request(`/events/${encodeURIComponent(eventId)}`, { method: 'DELETE' });
}

export function getMyEvents(roomId) {
  const params = new URLSearchParams();
  if (roomId) params.set('room_id', roomId);
  return request(`/profile/events${params.size ? `?${params}` : ''}`);
}

export function decideBooking(bookingId, status) {
  return request(`/bookings/${encodeURIComponent(bookingId)}`, {
    method: 'PATCH', body: JSON.stringify({ status }),
  });
}

export function cancelBooking(bookingId) {
  return request(`/bookings/${encodeURIComponent(bookingId)}`, { method: 'DELETE' });
}

export function joinEvent(eventId) {
  return request(`/events/${encodeURIComponent(eventId)}/join`, { method: 'POST' });
}

export async function getEvents(date, timeZone, roomId) {
  const params = new URLSearchParams({ date, time_zone: timeZone, limit: '100' });
  if (roomId) params.set('room_id', roomId);
  const items = [];
  let cursor;
  do {
    if (cursor) params.set('cursor', cursor);
    const page = await request(`/events?${params}`);
    items.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return { items, next_cursor: null };
}

export function createRoom(name, userId) {
  return request('/create-rooms', {
    method: 'POST',
    headers: userId ? { 'X-User-ID': userId } : {},
    body: JSON.stringify({ name: name.trim() }),
  });
}
