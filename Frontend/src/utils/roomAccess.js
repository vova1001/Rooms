import { getRooms, getRoomAvailability } from '../api/http';
import { normalizeRoom } from './rooms';

export function getRoomEntryStage(room, availability, now = Date.now()) {
  if (!room) return 'missing';
  if (room.hasAccess || !room.isPrivate) return 'allowed';
  if (!Array.isArray(availability?.free) || availability.free.some((slot) => {
    const start = Date.parse(slot?.starts_at);
    const end = Date.parse(slot?.ends_at);
    return !Number.isFinite(start) || !Number.isFinite(end) || start >= end;
  })) {
    throw new Error('Invalid room availability response');
  }
  return availability.free.some((slot) => Date.parse(slot.starts_at) <= now && now < Date.parse(slot.ends_at)) ? 'code' : 'event';
}

export async function checkRoomEntry(roomId) {
  const rooms = await getRooms();
  const room = rooms.map(normalizeRoom).find((item) => item.id === roomId);
  if (!room || room.hasAccess || !room.isPrivate) return { room, stage: getRoomEntryStage(room) };
  const date = new Date().toISOString().slice(0, 10);
  const availability = await getRoomAvailability(roomId, date, 'UTC');
  if (new Date().toISOString().slice(0, 10) !== date) throw new Error('Room availability date changed');
  return { room, stage: getRoomEntryStage(room, availability) };
}
