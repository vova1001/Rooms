export function isEventOngoing(event, now = Date.now()) {
  return (!event?.status || event.status === 'active') && Date.parse(event?.starts_at) <= now && Date.parse(event?.ends_at) > now;
}

export function canEnterEvent(event, booking, isOrganizer, now = Date.now()) {
  return Boolean(event?.room?.id && isEventOngoing(event, now) && (isOrganizer || booking?.status === 'confirmed'));
}

export function includeOngoingEvents(items, bookings, organized, date, timeZone, roomId, now) {
  const events = new Map(items.map((event) => [event.id, event]));
  const format = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const day = (value) => {
    const parts = Object.fromEntries(format.formatToParts(value).map(({ type, value }) => [type, value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  const ownEvents = [...Object.values(bookings).filter((booking) => booking.status === 'confirmed').map((booking) => booking.event), ...Object.values(organized)];
  for (const event of ownEvents) {
    if (!event?.id || !isEventOngoing(event, now) || (roomId && event.room?.id !== roomId)) continue;
    if (day(new Date(event.starts_at)) <= date && day(new Date(Date.parse(event.ends_at) - 1)) >= date) events.set(event.id, event);
  }
  return [...events.values()].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
}
