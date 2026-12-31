/**
 * Adds whole months, clamping to the last day of short months. `anchorDay` is the day the
 * series normally falls on, so Jan 31 -> Feb 28 -> Mar 31 instead of drifting.
 */
export function addMonthsUtc(date: Date, months: number, anchorDay = date.getUTCDate()): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(anchorDay, lastDay));
  return next;
}

/** Converts a wall-clock hour on a calendar day in an IANA timezone to an instant. */
export function zonedHourToUtc(day: Date, hour: number, timeZone: string): Date {
  const wall = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour);
  const offsetAt = (instant: number) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    }).formatToParts(new Date(instant));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute')) - instant;
  };
  // The second pass corrects the offset when a daylight-saving change falls in between
  const guess = wall - offsetAt(wall);
  return new Date(wall - offsetAt(guess));
}
