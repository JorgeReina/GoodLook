import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { AppointmentStatus } from '../api/appointment-status';

export interface WorkingHour { weekday: number; startTime: string; endTime: string; }
export interface Closure { id: string; startAt: string; endAt: string; }
export interface AgendaItem {
  id: string; serviceName: string; customerName: string; startAt: string; endAt: string;
  status: AppointmentStatus; notes: string | null;
}
export interface Agenda {
  timezone: string; from: string; to: string; hours: WorkingHour[]; closures: Closure[]; appointments: AgendaItem[];
}

@Injectable({ providedIn: 'root' })
export class AgendaApi {
  private readonly http = inject(HttpClient);

  /** Semana de producto (Gestión y Mi agenda). El GET del piloto `/api/appointments/agenda` usa otro contrato. */
  week(businessId: string, professionalId: string, weekStart: string) {
    return this.http.get<Agenda>('/api/agenda', { params: { businessId, professionalId, weekStart } });
  }
}
