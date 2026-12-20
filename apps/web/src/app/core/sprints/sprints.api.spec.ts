import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SprintsApi } from './sprints.api';

const BASE = '/api/workspaces/ws-1/projects/p-1/sprints';

describe('SprintsApi', () => {
  let api: SprintsApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(SprintsApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists, creates and updates sprints', () => {
    api.list('ws-1', 'p-1').subscribe();
    http.expectOne({ method: 'GET', url: BASE }).flush([]);

    api.create('ws-1', 'p-1', { goal: 'Ship' }).subscribe();
    const create = http.expectOne({ method: 'POST', url: BASE });
    expect(create.request.body).toEqual({ goal: 'Ship' });
    create.flush({});

    api.update('ws-1', 'p-1', 's-1', { name: 'Renamed' }).subscribe();
    const update = http.expectOne({ method: 'PATCH', url: `${BASE}/s-1` });
    expect(update.request.body).toEqual({ name: 'Renamed' });
    update.flush({});
  });

  it('starts, completes and deletes a sprint', () => {
    const dates = { startDate: '2026-12-21', endDate: '2027-01-03' };
    api.start('ws-1', 'p-1', 's-1', dates).subscribe();
    const start = http.expectOne({ method: 'POST', url: `${BASE}/s-1/start` });
    expect(start.request.body).toEqual(dates);
    start.flush({});

    api.complete('ws-1', 'p-1', 's-1', { moveOpenTasksTo: null }).subscribe();
    const complete = http.expectOne({
      method: 'POST',
      url: `${BASE}/s-1/complete`,
    });
    expect(complete.request.body).toEqual({ moveOpenTasksTo: null });
    complete.flush({});

    api.delete('ws-1', 'p-1', 's-1').subscribe();
    http.expectOne({ method: 'DELETE', url: `${BASE}/s-1` }).flush(null);
  });
});
