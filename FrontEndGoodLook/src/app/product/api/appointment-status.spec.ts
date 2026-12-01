import {
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_STATUSES,
  appointmentStatusLabel,
  isAppointmentStatus,
} from './appointment-status';

describe('estado de cita', () => {
  it('cubre exactamente booked, completed, cancelled y no_show', () => {
    expect(APPOINTMENT_STATUSES).toEqual(['booked', 'completed', 'cancelled', 'no_show']);
    for (const status of APPOINTMENT_STATUSES) {
      expect(isAppointmentStatus(status)).toBeTrue();
    }
    expect(isAppointmentStatus('pending')).toBeFalse();
  });

  it('etiqueta los cuatro valores del contrato', () => {
    expect(APPOINTMENT_STATUS_LABELS).toEqual({
      booked: 'Confirmada',
      completed: 'Completada',
      cancelled: 'Cancelada',
      no_show: 'No presentado',
    });
    expect(appointmentStatusLabel('booked')).toBe('Confirmada');
    expect(appointmentStatusLabel('completed')).toBe('Completada');
    expect(appointmentStatusLabel('cancelled')).toBe('Cancelada');
    expect(appointmentStatusLabel('no_show')).toBe('No presentado');
  });

  it('no rompe la vista con un valor desconocido', () => {
    expect(appointmentStatusLabel('unexpected')).toBe('Estado desconocido');
    expect(appointmentStatusLabel('')).toBe('Estado desconocido');
  });
});
