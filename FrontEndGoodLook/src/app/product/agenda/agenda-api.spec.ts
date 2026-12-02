import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { AgendaApi } from './agenda-api';

describe('AgendaApi', () => {
  it('carga la semana de producto en GET /api/agenda, sin ?status=', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const api = TestBed.inject(AgendaApi);
    const http = TestBed.inject(HttpTestingController);
    const result = firstValueFrom(api.week('studio', 'ana', '2026-03-23'));
    const request = http.expectOne(item => item.url === '/api/agenda');
    expect(request.request.params.get('businessId')).toBe('studio');
    expect(request.request.params.get('professionalId')).toBe('ana');
    expect(request.request.params.get('weekStart')).toBe('2026-03-23');
    expect(request.request.params.get('status')).toBeNull();
    expect(request.request.params.keys()).toEqual(['businessId', 'professionalId', 'weekStart']);
    expect(http.match(r => r.url === '/api/appointments/agenda' || r.urlWithParams.startsWith('/api/appointments/agenda')).length).toBe(0);
    const week = {
      timezone: 'UTC', from: '2026-03-23T00:00:00.000Z', to: '2026-03-30T00:00:00.000Z',
      hours: [], closures: [], appointments: [],
    };
    request.flush(week);
    await expectAsync(result).toBeResolvedTo(week);
    http.verify();
  });
});
