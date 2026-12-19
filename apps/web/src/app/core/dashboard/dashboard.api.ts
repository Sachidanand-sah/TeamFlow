import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { DashboardDto } from '@teamflow/shared';
import { Observable } from 'rxjs';

/** Thin HTTP wrapper: no state, no business rules. Pages own their state. */
@Injectable({ providedIn: 'root' })
export class DashboardApi {
  private readonly http = inject(HttpClient);

  get(): Observable<DashboardDto> {
    return this.http.get<DashboardDto>('/api/dashboard');
  }
}
