export const APPOINTMENT_STATUSES = ['booked', 'completed', 'cancelled', 'no_show'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const AGENDA_APPOINTMENT_STATUS_LABELS = {
  booked: 'Confirmada',
  completed: 'Completada',
  cancelled: 'Cancelada',
  no_show: 'No asistió',
} as const satisfies Record<AppointmentStatus, string>;

export const CUSTOMER_APPOINTMENT_STATUS_LABELS = {
  booked: 'Confirmada',
  completed: 'Completada',
  cancelled: 'Cancelada',
  no_show: 'No presentada',
} as const satisfies Record<AppointmentStatus, string>;

export function appointmentStatusLabel(
  status: string,
  labels: Record<AppointmentStatus, string> = AGENDA_APPOINTMENT_STATUS_LABELS,
  unknown = status,
) {
  return isAppointmentStatus(status) ? labels[status] : unknown;
}

export function isAppointmentStatus(value: string): value is AppointmentStatus {
  return (APPOINTMENT_STATUSES as readonly string[]).includes(value);
}
