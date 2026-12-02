import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { productRoutes } from '../product.routes';
import { ShellComponent } from '../shell.component';

describe('Acceso de producto', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<ShellComponent>;
  let host: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter(productRoutes), provideHttpClient(), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(ShellComponent);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne('/api/auth/me').flush({ code: 'unauthenticated' }, { status: 401, statusText: 'Unauthorized' });
    await TestBed.inject(Router).navigateByUrl('/acceso');
    fixture.detectChanges();
    host = fixture.nativeElement;
  });

  afterEach(() => http.verify());

  function fill(selector: string, value: string) {
    const input = host.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  async function submitLogin() {
    fill('input[type="email"]', 'person@example.test');
    fill('input[type="password"]', 'prueba-local-123');
    fixture.detectChanges();
    host.querySelector('form')!.requestSubmit();
    await new Promise(resolve => setTimeout(resolve, 0));
  }

  it('explica invalid_credentials por code y no muestra el message del servidor', async () => {
    await submitLogin();
    http.expectOne({ method: 'POST', url: '/api/auth/login' })
      .flush({ code: 'invalid_credentials', message: 'Invalid credentials' }, { status: 401, statusText: 'Unauthorized' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.textContent).toContain('El correo o la contraseña no son correctos.');
    expect(host.textContent).not.toContain('Invalid credentials');
  });

  it('explica un code desconocido con un mensaje genérico', async () => {
    await submitLogin();
    http.expectOne({ method: 'POST', url: '/api/auth/login' })
      .flush({ code: 'weird_new_code', message: 'leak from server' }, { status: 400, statusText: 'Bad Request' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.textContent).toContain('No se pudo completar la solicitud');
    expect(host.textContent).not.toContain('leak from server');
  });

  it('explica rate_limited en el acceso', async () => {
    await submitLogin();
    http.expectOne({ method: 'POST', url: '/api/auth/login' })
      .flush({ code: 'rate_limited' }, { status: 429, statusText: 'Too Many Requests' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.textContent).toContain('demasiados intentos');
  });

  it('explica request_too_large en el acceso', async () => {
    await submitLogin();
    http.expectOne({ method: 'POST', url: '/api/auth/login' })
      .flush({ code: 'request_too_large' }, { status: 413, statusText: 'Payload Too Large' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.textContent).toContain('demasiado grande');
  });

  it('explica account_already_exists al registrar', async () => {
    await TestBed.inject(Router).navigateByUrl('/acceso?modo=registro');
    fixture.detectChanges();
    fill('input[autocomplete="name"]', 'Persona de prueba');
    fill('input[type="email"]', 'person@example.test');
    fill('input[type="password"]', 'prueba-local-123');
    host.querySelector('form')!.requestSubmit();
    await new Promise(resolve => setTimeout(resolve, 0));
    http.expectOne({ method: 'POST', url: '/api/auth/register' })
      .flush({ code: 'account_already_exists' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.textContent).toContain('Ya existe una cuenta con ese correo');
  });
});
