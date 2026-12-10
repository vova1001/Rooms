export function canCancelBooking(booking, event, now = Date.now()) {
  return Boolean(booking?.id && event?.is_free && ['pending', 'confirmed'].includes(booking.status) && Date.parse(event.starts_at) > now);
}

export function getBookingDisplayStatus(booking, event, now = Date.now()) {
  return booking.status === 'pending' && Date.parse(event?.starts_at) <= now ? 'unresolved' : booking.status;
}

export function groupProfileBookings(bookings, now = Date.now()) {
  const groups = { pending: [], confirmed: [], rejected: [], past: [], unresolved: [] };
  for (const booking of bookings) {
    const status = getBookingDisplayStatus(booking, booking.event, now);
    const end = Date.parse(booking.event?.ends_at);
    const key = status === 'confirmed' && Number.isFinite(end) && end <= now ? 'past' : status;
    if (groups[key]) groups[key].push(booking);
  }
  groups.past.sort((a, b) => Date.parse(b.event.ends_at) - Date.parse(a.event.ends_at));
  groups.confirmed.sort((a, b) => Date.parse(a.event.starts_at) - Date.parse(b.event.starts_at));
  groups.unresolved.sort((a, b) => Date.parse(b.event.starts_at) - Date.parse(a.event.starts_at));
  return groups;
}

export function groupOrganizerEvents(events, now = Date.now()) {
  const groups = { upcoming: [], past: [] };
  for (const event of events) {
    const end = Date.parse(event.ends_at);
    groups[Number.isFinite(end) && end <= now ? 'past' : 'upcoming'].push(event);
  }
  groups.upcoming.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  groups.past.sort((a, b) => Date.parse(b.ends_at) - Date.parse(a.ends_at));
  return groups;
}
