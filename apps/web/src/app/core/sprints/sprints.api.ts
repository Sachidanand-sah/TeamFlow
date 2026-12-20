import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import {
  CompleteSprintRequest,
  CreateSprintRequest,
  SprintDto,
  StartSprintRequest,
  UpdateSprintRequest,
} from '@teamflow/shared';
import { Observable } from 'rxjs';

/** Thin HTTP wrapper for /workspaces/:w/projects/:p/sprints. */
@Injectable({ providedIn: 'root' })
export class SprintsApi {
  private readonly http = inject(HttpClient);

  list(workspaceId: string, projectId: string): Observable<SprintDto[]> {
    return this.http.get<SprintDto[]>(this.base(workspaceId, projectId));
  }

  create(
    workspaceId: string,
    projectId: string,
    request: CreateSprintRequest,
  ): Observable<SprintDto> {
    return this.http.post<SprintDto>(
      this.base(workspaceId, projectId),
      request,
    );
  }

  update(
    workspaceId: string,
    projectId: string,
    sprintId: string,
    request: UpdateSprintRequest,
  ): Observable<SprintDto> {
    return this.http.patch<SprintDto>(
      this.one(workspaceId, projectId, sprintId),
      request,
    );
  }

  start(
    workspaceId: string,
    projectId: string,
    sprintId: string,
    request: StartSprintRequest,
  ): Observable<SprintDto> {
    return this.http.post<SprintDto>(
      `${this.one(workspaceId, projectId, sprintId)}/start`,
      request,
    );
  }

  complete(
    workspaceId: string,
    projectId: string,
    sprintId: string,
    request: CompleteSprintRequest,
  ): Observable<SprintDto> {
    return this.http.post<SprintDto>(
      `${this.one(workspaceId, projectId, sprintId)}/complete`,
      request,
    );
  }

  delete(
    workspaceId: string,
    projectId: string,
    sprintId: string,
  ): Observable<void> {
    return this.http.delete<void>(this.one(workspaceId, projectId, sprintId));
  }

  private base(workspaceId: string, projectId: string): string {
    return `/api/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/sprints`;
  }

  private one(
    workspaceId: string,
    projectId: string,
    sprintId: string,
  ): string {
    return `${this.base(workspaceId, projectId)}/${encodeURIComponent(sprintId)}`;
  }
}
