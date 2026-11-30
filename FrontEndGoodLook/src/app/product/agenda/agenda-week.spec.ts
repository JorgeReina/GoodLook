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

  it('muestra una etiqueta accesible Completada y no oculta esas citas', () => {
    const request = http.expectOne(item => item.url === '/api/agenda');
    expect(request.request.params.get('status')).toBeNull();
    expect(request.request.params.get('weekStart')).toBe(mondayStart());
    request.flush({
      timezone: 'UTC', from: mondayStart() + 'T00:00:00.000Z', to: mondayStart() + 'T00:00:00.000Z',
      hours: [], closures: [],
      appointments: [appointment('past', 'completed'), appointment('open', 'booked')],
    });
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    const completed = root.querySelector('.gl-appointment[data-status="completed"]')!;
    const booked = root.querySelector('.gl-appointment[data-status="booked"]')!;
    expect(completed.textContent).toContain('Completada');
    expect(completed.querySelector('.gl-visually-hidden')?.textContent).toContain('Estado de la cita');
    expect(completed.querySelector('.gl-appointment-status')?.getAttribute('data-status')).toBe('completed');
    expect(booked.textContent).toContain('Confirmada');
    expect(booked.textContent).not.toContain('Completada');
  });
});
