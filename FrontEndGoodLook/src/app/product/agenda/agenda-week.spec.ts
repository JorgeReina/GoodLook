import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AgendaWeek } from './agenda-week';
import { businessDay, mondayOf } from './week';

describe('Agenda semanal', () => {
  let http: HttpTestingController;
  let fixture: ReturnType<typeof TestBed.createComponent<AgendaWeek>>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AgendaWeek],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AgendaWeek);
    fixture.componentRef.setInput('businessId', 'studio');
    fixture.componentRef.setInput('professionalId', 'ana');
    fixture.componentRef.setInput('timezone', 'UTC');
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  function mondayStart() {
    return mondayOf(businessDay(new Date(), 'UTC'));
  }

  function appointment(id: string, status: string) {
    const day = mondayStart();
    return {
      id, serviceName: 'Corte ' + id, customerName: 'Cliente ' + id,
      startAt: day + 'T10:00:00.000Z', endAt: day + 'T10:30:00.000Z',
      status, notes: null,
    };
  }

  function flushWeek(appointments: ReturnType<typeof appointment>[]) {
    const request = http.expectOne(item => item.url === '/api/agenda');
    expect(request.request.params.get('status')).toBeNull();
    expect(request.request.params.get('weekStart')).toBe(mondayStart());
    expect(request.request.params.keys()).toEqual(['businessId', 'professionalId', 'weekStart']);
    request.flush({
      timezone: 'UTC', from: mondayStart() + 'T00:00:00.000Z', to: mondayStart() + 'T00:00:00.000Z',
      hours: [], closures: [], appointments,
    });
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('pide GET /api/agenda y muestra etiquetas accesibles de los cuatro estados', () => {
    const root = flushWeek([
      appointment('open', 'booked'),
      appointment('past', 'completed'),
      appointment('off', 'cancelled'),
      appointment('miss', 'no_show'),
    ]);
    expect(root.querySelector('.gl-appointment[data-status="booked"]')?.textContent).toContain('Confirmada');
    const completed = root.querySelector('.gl-appointment[data-status="completed"]')!;
    expect(completed.textContent).toContain('Completada');
    expect(completed.querySelector('.gl-visually-hidden')?.textContent).toContain('Estado de la cita');
    expect(root.querySelector('.gl-appointment[data-status="cancelled"]')?.textContent).toContain('Cancelada');
    const noShow = root.querySelector('.gl-appointment[data-status="no_show"]')!;
    expect(noShow.textContent).toContain('No presentado');
    expect(noShow.querySelector('.gl-visually-hidden')?.textContent).toContain('Estado de la cita');
    expect(root.querySelectorAll('.gl-appointment').length).toBe(4);
  });

  it('muestra Estado desconocido si llega un valor fuera del enum', () => {
    const root = flushWeek([appointment('odd', 'pending')]);
    const article = root.querySelector('.gl-appointment[data-status="pending"]')!;
    expect(article.textContent).toContain('Estado desconocido');
    expect(article.textContent).not.toContain('pending');
  });
});
