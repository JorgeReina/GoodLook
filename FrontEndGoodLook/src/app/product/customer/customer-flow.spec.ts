import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { productRoutes } from '../product.routes';
import { SessionService } from '../session.service';

const business = { id: 'studio', name: 'Estudio de prueba', timezone: 'Europe/Madrid', sector: 'Estética', address: 'Calle de prueba' };
const service = { id: 'cut', name: 'Corte', durationMinutes: 30, priceCents: 2200, currency: 'EUR' };
const professional = { id: 'ana', displayName: 'Ana', serviceIds: ['cut'] };
const slot = { startAt: '2030-01-01T17:00:00.000Z', endAt: '2030-01-01T17:30:00.000Z' };
const user = { id: 'customer', email: 'customer@example.test', displayName: 'Cliente' };

describe('Recorrido cliente de producto', () => {
  let harness: RouterTestingHarness;
  let http: HttpTestingController;
  const sessionUser = signal<typeof user | null>(user);
  const sessionStatus = signal<'active' | 'anonymous'>('active');

  beforeEach(async () => {
    sessionUser.set(user);
    sessionStatus.set('active');
    TestBed.configureTestingModule({ providers: [
      provideRouter(productRoutes), provideHttpClient(), provideHttpClientTesting(),
      { provide: SessionService, useValue: {
        user: sessionUser, status: sessionStatus, ensure: () => of({ status: sessionStatus() }),
      } },
    ] });
    harness = await RouterTestingHarness.create();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const render = () => harness.detectChanges();
  const content = () => harness.routeNativeElement!;

  function button(label: string): HTMLButtonElement {
    const match = Array.from(content().querySelectorAll<HTMLButtonElement>('button'))
      .find(item => item.textContent?.trim() === label);
    if (!match) throw new Error('Botón no encontrado: ' + label);
    return match;
  }

  function choose(label: string, value: string) {
    const select = content().querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    render();
  }

  function availability() {
    return http.expectOne(request => request.url === '/api/appointments/availability' &&
      request.params.get('serviceId') === service.id && request.params.get('professionalId') === professional.id);
  }

  function flushBusinessCatalog() {
    http.expectOne('/api/catalog/businesses/studio').flush(business);
    http.expectOne('/api/catalog/businesses/studio/services').flush([service]);
  }

  async function startBooking() {
    await harness.navigateByUrl('/reservar/studio');
    flushBusinessCatalog();
    render();
    http.expectNone(request => request.url.includes('/professionals'));
    choose('Servicio', 'cut');
    http.expectOne('/api/catalog/businesses/studio/professionals?serviceId=cut').flush([professional]);
    render();
    choose('Profesional', 'ana');
    availability().flush({ timezone: business.timezone, slots: [slot] });
    render();
    const input = content().querySelector<HTMLInputElement>('input[type=radio]')!;
    input.click();
    render();
  }

  it('navega del catálogo a una ficha con servicios reservables', async () => {
    await harness.navigateByUrl('/');
    http.expectOne('/api/catalog/businesses').flush([business]);
    render();
    expect(content().querySelector('a[href="/negocios/studio"]')?.textContent).toContain('Estudio de prueba');

    await harness.navigateByUrl('/negocios/studio');
    flushBusinessCatalog();
    render();
    expect(content().textContent).toContain('Corte');
    expect(content().querySelector('a[href="/reservar/studio?servicio=cut"]')).not.toBeNull();
  });

  it('abre un negocio que no aparece en la primera página del listado', async () => {
    const other = { ...business, id: 'otra', name: 'Otra ficha' };
    await harness.navigateByUrl('/');
    http.expectOne('/api/catalog/businesses').flush([other], { headers: { 'X-Has-More': 'true' } });
    render();
    expect(content().querySelector('a[href="/negocios/studio"]')).toBeNull();

    await harness.navigateByUrl('/negocios/studio');
    flushBusinessCatalog();
    render();
    expect(content().querySelector('h1')?.textContent).toContain('Estudio de prueba');
    expect(content().textContent).toContain('Corte');

    await harness.navigateByUrl('/reservar/studio');
    flushBusinessCatalog();
    render();
    expect(content().textContent).toContain('Estudio de prueba');
    expect(content().querySelector('select[aria-label="Servicio"]')).not.toBeNull();
  });

  it('trata el 404 de la ficha como no encontrado y deja reintentar un error de red', async () => {
    await harness.navigateByUrl('/negocios/studio');
    http.expectOne('/api/catalog/businesses/studio').flush({ code: 'not_found' }, { status: 404, statusText: 'Not Found' });
    render();
    expect(content().textContent).toContain('El negocio no está disponible');
    http.expectNone('/api/catalog/businesses/studio/services');

    await harness.navigateByUrl('/reservar/studio');
    http.expectOne('/api/catalog/businesses/studio').flush({ code: 'invalid_input' }, { status: 400, statusText: 'Bad Request' });
    render();
    expect(content().textContent).toContain('El negocio no está disponible');

    await harness.navigateByUrl('/negocios/studio');
    http.expectOne('/api/catalog/businesses/studio').error(new ProgressEvent('error'));
    render();
    expect(content().textContent).toContain('No pudimos cargar la ficha');
    button('Volver a intentar').click();
    flushBusinessCatalog();
    render();
    expect(content().textContent).toContain('Corte');
  });

  it('mantiene la clave y el cuerpo al reintentar una reserva de resultado incierto', async () => {
    await startBooking();
    button('Confirmar reserva').click();
    const request = http.expectOne({ method: 'POST', url: '/api/bookings' });
    const idempotencyKey = request.request.headers.get('Idempotency-Key');
    const body = request.request.body;
    expect(idempotencyKey).toMatch(/^[a-f0-9-]{36}$/i);
    expect(body).toEqual({
      businessId: business.id, serviceId: service.id, professionalId: professional.id,
      startAt: slot.startAt, notes: null, quote: { priceCents: 2200, currency: 'EUR', durationMinutes: 30 },
    });
    request.error(new ProgressEvent('error'));
    render();
    expect(content().textContent).not.toContain('Cita confirmada');
    button('Reintentar confirmación').click();
    const retry = http.expectOne('/api/bookings');
    expect(retry.request.headers.get('Idempotency-Key')).toBe(idempotencyKey);
    expect(retry.request.body).toEqual(body);
    retry.flush({ id: 'booking', ...slot, priceCents: 2200, currency: 'EUR', status: 'booked' });
    render();
    expect(content().textContent).toContain('Cita confirmada');
  });

  it('deshabilita la confirmación sin conexión y permite reintentar al recuperarla', async () => {
    await startBooking();
    try {
      window.dispatchEvent(new Event('offline'));
      render();
      expect(button('Confirmar reserva').disabled).toBeTrue();
      button('Confirmar reserva').click();
      http.expectNone('/api/bookings');

      window.dispatchEvent(new Event('online'));
      render();
      button('Confirmar reserva').click();
      http.expectOne('/api/bookings').error(new ProgressEvent('error'));
      render();
      window.dispatchEvent(new Event('offline'));
      render();
      expect(button('Reintentar confirmación').disabled).toBeTrue();
      http.expectNone('/api/bookings');
    } finally {
      window.dispatchEvent(new Event('online'));
    }
  });

  it('muestra un cambio de oferta y espera otra confirmación antes de enviar', async () => {
    await startBooking();
    button('Confirmar reserva').click();
    const previous = http.expectOne('/api/bookings');
    const quote = { priceCents: 2600, currency: 'EUR', durationMinutes: 30 };
    previous.flush({ code: 'offer_changed', quote }, { status: 409, statusText: 'Conflict' });
    render();
    expect(content().textContent).toContain('La oferta ha cambiado');
    http.expectNone('/api/bookings');
    button('Confirmar reserva').click();
    const request = http.expectOne('/api/bookings');
    expect(request.request.body.quote).toEqual(quote);
    expect(request.request.headers.get('Idempotency-Key')).not.toBe(previous.request.headers.get('Idempotency-Key'));
    request.flush({ code: 'slot_unavailable' }, { status: 409, statusText: 'Conflict' });
    availability().flush({ timezone: business.timezone, slots: [] });
    render();
    expect(content().textContent).toContain('Ese hueco ya no está disponible');
    expect(content().textContent).not.toContain('Cita confirmada');
  });

  it('explica rate_limited y request_too_large al confirmar una reserva', async () => {
    await startBooking();
    button('Confirmar reserva').click();
    http.expectOne('/api/bookings').flush({ code: 'rate_limited' }, { status: 429, statusText: 'Too Many Requests' });
    render();
    expect(content().textContent).toContain('demasiados intentos');
    button('Confirmar reserva').click();
    http.expectOne('/api/bookings').flush({ code: 'request_too_large' }, { status: 413, statusText: 'Payload Too Large' });
    render();
    expect(content().textContent).toContain('demasiado grande');
  });

  it('descarta la consulta anterior cuando se elige otro profesional', async () => {
    const second = { ...professional, id: 'bea', displayName: 'Bea' };
    await harness.navigateByUrl('/reservar/studio?servicio=cut');
    flushBusinessCatalog();
    http.expectOne('/api/catalog/businesses/studio/professionals?serviceId=cut').flush([professional, second]);
    render();

    choose('Profesional', 'ana');
    const oldQuery = availability();
    choose('Profesional', 'bea');
    expect(oldQuery.cancelled).toBeTrue();
    http.expectOne(request => request.url === '/api/appointments/availability' &&
      request.params.get('professionalId') === second.id).flush({ timezone: business.timezone, slots: [slot] });
    render();
    content().querySelector<HTMLInputElement>('input[type=radio]')!.click();
    render();
    expect(content().textContent).toContain('Corte · Bea');
  });

  it('reanuda el hueco seleccionado al regresar desde el acceso', async () => {
    sessionUser.set(null);
    sessionStatus.set('anonymous');
    await startBooking();
    const signIn = content().querySelector<HTMLAnchorElement>('a[href^="/acceso"]')!;
    const router = TestBed.inject(Router);
    expect(router.parseUrl(signIn.getAttribute('href')!).queryParams['retorno']).toBe('/reservar/studio');
    await harness.navigateByUrl(signIn.getAttribute('href')!);
    sessionUser.set(user);
    sessionStatus.set('active');
    await harness.navigateByUrl('/reservar/studio');
    flushBusinessCatalog();
    render();
    http.expectOne('/api/catalog/businesses/studio/professionals?serviceId=cut').flush([professional]);
    render();
    availability().flush({ timezone: business.timezone, slots: [slot] });
    render();
    expect(content().querySelector<HTMLInputElement>('input[type=radio]')!.checked).toBeTrue();
    expect(button('Confirmar reserva').disabled).toBeFalse();
  });

  it('presenta el nombre, hora e importe histórico devueltos por Mis citas', async () => {
    await harness.navigateByUrl('/mis-citas');
    const request = http.expectOne(item => item.url === '/api/me/bookings' && !!item.params.get('from') && !!item.params.get('to'));
    const appointment = { id: 'booking', businessId: business.id, businessName: business.name, timezone: business.timezone,
      professionalId: professional.id, professionalName: professional.displayName, serviceId: service.id, serviceName: service.name,
      ...slot, priceCents: 1800, currency: 'EUR', status: 'booked' };
    request.flush({ items: [appointment], nextCursor: 'next' });
    render();
    expect(content().textContent).toContain('Estudio de prueba');
    expect(content().textContent).toContain('18,00');
    expect(content().textContent).toContain('18:00');

    button('Ver más citas').click();
    const more = http.expectOne(item => item.url === '/api/me/bookings' && item.params.get('cursor') === 'next');
    expect(more.request.params.get('from')).toBe(request.request.params.get('from'));
    more.flush({ items: [{ ...appointment, id: 'second', serviceName: 'Peinado', priceCents: 2600 }], nextCursor: null });
    render();
    expect(content().textContent).toContain('18,00');
    expect(content().textContent).toContain('26,00');
  });

  it('acepta los estados del contrato en Mis citas y no filtra el listado en el cliente', async () => {
    await harness.navigateByUrl('/mis-citas');
    const request = http.expectOne(item => item.url === '/api/me/bookings');
    expect(request.request.params.get('status')).toBeNull();
    const base = { businessId: business.id, businessName: business.name, timezone: business.timezone,
      professionalId: professional.id, professionalName: professional.displayName, serviceId: service.id,
      startAt: '2026-01-02T10:00:00.000Z', endAt: '2026-01-02T10:30:00.000Z',
      priceCents: 1800, currency: 'EUR' };
    request.flush({ items: [
      { ...base, id: 'a', serviceName: 'Corte', status: 'booked' },
      { ...base, id: 'b', serviceName: 'Color', status: 'cancelled' },
      { ...base, id: 'c', serviceName: 'Barba', status: 'no_show' },
      { ...base, id: 'd', serviceName: 'Peinado', status: 'completed' },
      { ...base, id: 'e', serviceName: 'Otro', status: 'pending' },
    ], nextCursor: null });
    render();
    expect(content().textContent).toContain('Confirmada');
    expect(content().textContent).toContain('Cancelada');
    expect(content().textContent).toContain('No presentado');
    expect(content().textContent).toContain('Completada');
    expect(content().textContent).toContain('Estado desconocido');
    expect(content().querySelectorAll('li').length).toBe(5);
  });
});
