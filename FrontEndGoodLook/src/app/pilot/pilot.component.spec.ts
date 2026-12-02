import { Subject, of, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { PilotComponent } from './pilot.component';
import { PilotApiService, type PilotAvailability } from './pilot-api.service';
import { ChangeDetectorRef } from '@angular/core';

describe('Pilot registration', () => {
  let api: jasmine.SpyObj<PilotApiService>;
  let component: PilotComponent;
  beforeEach(() => {
    api = jasmine.createSpyObj<PilotApiService>('PilotApiService', ['register']);
    component = new PilotComponent(api, {markForCheck: () => {}} as ChangeDetectorRef);
    component.name = 'Prueba'; component.email = 'test@example.test'; component.password = 'test password';
  });
  it('explains missing name, invalid email and short password without sending a request', async () => {
    component.name = '  '; await component.register();
    expect(component.error).toContain('nombre');
    component.name = 'Prueba'; component.email = 'invalid'; await component.register();
    expect(component.error).toContain('correo');
    component.email = 'test@example.test'; component.password = 'short'; await component.register();
    expect(component.error).toContain('entre 10 y 128 caracteres');
    expect(api.register).not.toHaveBeenCalled();
  });
  for (const [status, message] of [[400, 'datos'], [403, 'dirección'], [409, 'Ya existe'], [429, 'intentos'], [503, 'disponible']] as const) {
    it(`explains a registration failure with status ${status}`, async () => {
      api.register.and.returnValue(throwError(() => new HttpErrorResponse({status})));
      await component.register();
      expect(component.error).toContain(message);
      expect(component.busy).toBeFalse();
    });
  }
  it('explains account_already_exists and request_too_large from the error body', async () => {
    api.register.and.returnValue(throwError(() => new HttpErrorResponse({
      status: 409, error: { code: 'account_already_exists' },
    })));
    await component.register();
    expect(component.error).toContain('Ya existe');
    api.register.and.returnValue(throwError(() => new HttpErrorResponse({
      status: 413, error: { code: 'request_too_large' },
    })));
    await component.register();
    expect(component.error).toContain('demasiado grande');
  });
});

describe('Pilot login', () => {
  let api: jasmine.SpyObj<PilotApiService>;
  let component: PilotComponent;
  beforeEach(() => {
    api = jasmine.createSpyObj<PilotApiService>('PilotApiService', ['login']);
    component = new PilotComponent(api, {markForCheck: () => {}} as ChangeDetectorRef);
    component.email = 'test@example.test'; component.password = 'test password';
  });
  it('explains invalid_credentials without showing the server message', async () => {
    api.login.and.returnValue(throwError(() => new HttpErrorResponse({
      status: 401, error: { code: 'invalid_credentials', message: 'Invalid credentials' },
    })));
    await component.login();
    expect(component.error).toContain('Comprueba tus datos');
    expect(component.error).not.toContain('Invalid credentials');
  });
  it('explains rate_limited on login', async () => {
    api.login.and.returnValue(throwError(() => new HttpErrorResponse({
      status: 429, error: { code: 'rate_limited' },
    })));
    await component.login();
    expect(component.error).toContain('intentos');
  });
});

describe('Pilot availability', () => {
  let api: jasmine.SpyObj<PilotApiService>;
  let component: PilotComponent;
  beforeEach(() => {
    api = jasmine.createSpyObj<PilotApiService>('PilotApiService', ['availability','createAppointment']);
    component = new PilotComponent(api, {markForCheck: () => {}} as ChangeDetectorRef);
    component.businessId = 'business'; component.professionalId = 'professional'; component.serviceId = 'service';
    component.user = {id:'user',email:'user@example.test',displayName:'User'};
  });
  it('ignores stale responses after a different professional is selected', async () => {
    const oldRequest = new Subject<PilotAvailability>();
    const newRequest = new Subject<PilotAvailability>();
    api.availability.and.returnValues(oldRequest, newRequest);
    const first = component.loadAvailability();
    component.professionalId = 'new-professional';
    const second = component.loadAvailability();
    newRequest.next({timezone:'UTC',slots:[{startAt:'2030-01-01T12:00:00.000Z',endAt:'2030-01-01T12:30:00.000Z'}]}); newRequest.complete();
    await second;
    oldRequest.next({timezone:'UTC',slots:[]}); oldRequest.complete();
    await first;
    expect(component.availability?.slots.length).toBe(1);
    expect(component.loadingAvailability).toBeFalse();
  });
  it('distinguishes a 422 unavailable offer from a 503 outage', async () => {
    api.availability.and.returnValue(throwError(() => new HttpErrorResponse({
      status: 422, error: { code: 'unavailable' },
    })));
    await component.loadAvailability();
    expect(component.error).toContain('no ofrece ese servicio');
    api.availability.and.returnValue(throwError(() => new HttpErrorResponse({
      status: 503, error: { code: 'unavailable' },
    })));
    await component.loadAvailability();
    expect(component.error).toContain('consultar los horarios');
    expect(component.error).not.toContain('no ofrece ese servicio');
  });
  it('only books a returned future slot and invalidates it after conflict', async () => {
    const startAt = new Date(Date.now() + 3600000).toISOString();
    component.availability = {timezone:'UTC', slots:[{startAt,endAt:new Date(Date.now()+5400000).toISOString()}]};
    component.selectedSlot = startAt;
    api.createAppointment.and.returnValue(throwError(() => new HttpErrorResponse({
      status: 409, error: { code: 'conflict' },
    })));
    await component.reserve();
    expect(api.createAppointment).toHaveBeenCalled();
    expect(component.availability).toBeNull();
    expect(component.error).toContain('ocuparse');
  });
  it('explains slot_unavailable and rate_limited when booking', async () => {
    const startAt = new Date(Date.now() + 3600000).toISOString();
    component.availability = {timezone:'UTC', slots:[{startAt,endAt:new Date(Date.now()+5400000).toISOString()}]};
    component.selectedSlot = startAt;
    api.createAppointment.and.returnValue(throwError(() => new HttpErrorResponse({
      status: 409, error: { code: 'slot_unavailable' },
    })));
    await component.reserve();
    expect(component.error).toContain('ocuparse');
    component.availability = {timezone:'UTC', slots:[{startAt,endAt:new Date(Date.now()+5400000).toISOString()}]};
    component.selectedSlot = startAt;
    api.createAppointment.and.returnValue(throwError(() => new HttpErrorResponse({
      status: 429, error: { code: 'rate_limited' },
    })));
    await component.reserve();
    expect(component.error).toContain('intentos');
  });
  it('does not submit an invented slot', async () => {
    component.selectedSlot = new Date(Date.now() + 3600000).toISOString();
    component.availability = {timezone:'UTC',slots:[]};
    await component.reserve();
    expect(api.createAppointment).not.toHaveBeenCalled();
  });
});
