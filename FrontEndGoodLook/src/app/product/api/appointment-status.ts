export const APPOINTMENT_STATUSES = ['booked', 'completed', 'cancelled', 'no_show'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const APPOINTMENT_STATUS_LABELS = {
  booked: 'Confirmada',
  completed: 'Completada',
  cancelled: 'Cancelada',
  no_show: 'No presentado',
} as const satisfies Record<AppointmentStatus, string>;

export function appointmentStatusLabel(status: string, unknown = 'Estado desconocido') {
  return isAppointmentStatus(status) ? APPOINTMENT_STATUS_LABELS[status] : unknown;
}

export function isAppointmentStatus(value: string): value is AppointmentStatus {
  return (APPOINTMENT_STATUSES as readonly string[]).includes(value);
}
