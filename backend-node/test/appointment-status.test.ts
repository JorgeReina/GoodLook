import { test } from 'node:test';
import assert from 'node:assert/strict';
import { customerSeesAppointment, effectiveAppointmentStatus } from '../src/appointments/status.js';

const end = '2030-01-07T10:30:00.000Z';

test('booked stays booked until the interval ends and then reads as completed', () => {
  assert.equal(effectiveAppointmentStatus('booked', end, Date.parse('2030-01-07T10:29:59.000Z')), 'booked');
  assert.equal(effectiveAppointmentStatus('booked', end, Date.parse(end)), 'booked');
  assert.equal(effectiveAppointmentStatus('booked', end, Date.parse('2030-01-07T10:30:00.001Z')), 'completed');
  assert.equal(effectiveAppointmentStatus('cancelled', end, Date.parse('2030-01-08T00:00:00.000Z')), 'cancelled');
  assert.equal(effectiveAppointmentStatus('no_show', end, Date.parse('2030-01-08T00:00:00.000Z')), 'completed');
});

test('customers do not see completed rows, including booked rows whose end has passed', () => {
  assert.equal(customerSeesAppointment('booked', end, Date.parse('2030-01-07T10:00:00.000Z')), true);
  assert.equal(customerSeesAppointment('booked', end, Date.parse(end)), true);
  assert.equal(customerSeesAppointment('booked', end, Date.parse('2030-01-07T10:30:00.001Z')), false);
  assert.equal(customerSeesAppointment('completed', end, Date.parse('2030-01-01T00:00:00.000Z')), false);
  assert.equal(customerSeesAppointment('cancelled', end, Date.parse('2030-01-08T00:00:00.000Z')), true);
});
