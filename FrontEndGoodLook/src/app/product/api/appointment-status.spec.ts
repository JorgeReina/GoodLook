import {
  AGENDA_APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_STATUSES,
  CUSTOMER_APPOINTMENT_STATUS_LABELS,
  appointmentStatusLabel,
  isAppointmentStatus,
} from './appointment-status';

describe('estado de cita', () => {
  it('incluye completed junto al resto de valores del contrato', () => {
    expect(APPOINTMENT_STATUSES).toEqual(['booked', 'completed', 'cancelled', 'no_show']);
    expect(isAppointmentStatus('completed')).toBeTrue();
    expect(isAppointmentStatus('pending')).toBeFalse();
  });

  it('etiqueta completed como Completada en agenda y en citas del cliente', () => {
    expect(AGENDA_APPOINTMENT_STATUS_LABELS.completed).toBe('Completada');
    expect(CUSTOMER_APPOINTMENT_STATUS_LABELS.completed).toBe('Completada');
    expect(appointmentStatusLabel('completed')).toBe('Completada');
    expect(appointmentStatusLabel('completed', CUSTOMER_APPOINTMENT_STATUS_LABELS)).toBe('Completada');
  });

  it('conserva las etiquetas de los demás estados y un desconocido no rompe la vista', () => {
    expect(appointmentStatusLabel('booked')).toBe('Confirmada');
    expect(appointmentStatusLabel('cancelled')).toBe('Cancelada');
    expect(appointmentStatusLabel('no_show')).toBe('No asistió');
    expect(appointmentStatusLabel('no_show', CUSTOMER_APPOINTMENT_STATUS_LABELS)).toBe('No presentada');
    expect(appointmentStatusLabel('unexpected', CUSTOMER_APPOINTMENT_STATUS_LABELS, 'Estado desconocido'))
      .toBe('Estado desconocido');
  });
});
