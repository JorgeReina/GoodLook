import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { productRoutes } from '../product.routes';
import { SessionService } from '../session.service';

const user = { id: 'person', email: 'person@example.test', displayName: 'Persona de prueba' };
const token = 'a'.repeat(64);

describe('Aceptar invitación', () => {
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
        user: sessionUser, status: sessionStatus,
        ensure: () => of({ status: sessionStatus() }),
        refresh: () => of({ status: sessionStatus() }),
      } },
    ] });
    harness = await RouterTestingHarness.create();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function open() {
    await harness.navigateByUrl('/invitacion#token=' + token);
    harness.detectChanges();
  }

  function acceptButton(): HTMLButtonElement {
    const match = Array.from(harness.routeNativeElement!.querySelectorAll('button'))
      .find(item => item.textContent?.trim() === 'Aceptar invitación');
    if (!match) throw new Error('Botón de aceptar no encontrado');
    return match;
  }

  it('explica unavailable al aceptar y deja el genérico en otros códigos', async () => {
    await open();
    acceptButton().click();
    await new Promise(resolve => setTimeout(resolve, 0));
    http.expectOne({ method: 'POST', url: '/api/invitations/accept' })
      .flush({ code: 'unavailable' }, { status: 403, statusText: 'Forbidden' });
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(harness.routeNativeElement!.textContent).toContain('La invitación no es válida o ha caducado');

    acceptButton().click();
    await new Promise(resolve => setTimeout(resolve, 0));
    http.expectOne({ method: 'POST', url: '/api/invitations/accept' })
      .flush({ code: 'invalid_input' }, { status: 400, statusText: 'Bad Request' });
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(harness.routeNativeElement!.textContent).toContain('No se pudo aceptar la invitación');
    expect(harness.routeNativeElement!.textContent).not.toContain('La invitación no es válida o ha caducado');
  });
});
