/** Occupying statuses block the professional's time. Cancelled rows do not. */
export const OCCUPYING_STATUSES = "('booked','completed','no_show')" as const;

export function appointmentInstantMs(value: Date | string): number {
  const date = value instanceof Date ? value : new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z');
  const ms = date.valueOf();
  if (!Number.isFinite(ms)) throw new Error('Invalid appointment time');
  return ms;
}

/** A booked interval that has already ended is completed when read. */
export function effectiveAppointmentStatus(status: string, endAt: Date | string, now: number): string {
  if (status === 'booked' && appointmentInstantMs(endAt) <= now) return 'completed';
  return status;
}

export function customerSeesAppointment(status: string, endAt: Date | string, now: number): boolean {
  return effectiveAppointmentStatus(status, endAt, now) !== 'completed';
}
