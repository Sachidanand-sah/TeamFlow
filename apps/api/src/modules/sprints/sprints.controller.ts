import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { SprintDto } from '@teamflow/shared';
import { CurrentMember } from '../workspaces/decorators/current-member.decorator';
import {
  RequireWorkspaceRole,
  WorkspaceRoleGuard,
} from '../workspaces/guards/workspace-role.guard';
import { WorkspaceMember } from '../workspaces/workspace-member';
import {
  CompleteSprintDto,
  CreateSprintDto,
  StartSprintDto,
  UpdateSprintDto,
} from './dto/sprint.dto';
import { SprintsService } from './sprints.service';

/**
 * Members plan and run sprints (like editing tasks); only admins delete one,
 * because that silently reshuffles everyone's planning.
 */
@UseGuards(WorkspaceRoleGuard)
@Controller('workspaces/:workspaceId/projects/:projectId/sprints')
export class SprintsController {
  constructor(private readonly sprints: SprintsService) {}

  @RequireWorkspaceRole('VIEWER')
  @Get()
  list(
    @CurrentMember() member: WorkspaceMember,
    @Param('projectId', ParseUUIDPipe) projectId: string,
  ): Promise<SprintDto[]> {
    return this.sprints.list(member, projectId);
  }

  @RequireWorkspaceRole('MEMBER')
  @Post()
  create(
    @CurrentMember() member: WorkspaceMember,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: CreateSprintDto,
  ): Promise<SprintDto> {
    return this.sprints.create(member, projectId, dto);
  }

  @RequireWorkspaceRole('MEMBER')
  @Patch(':sprintId')
  update(
    @CurrentMember() member: WorkspaceMember,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('sprintId', ParseUUIDPipe) sprintId: string,
    @Body() dto: UpdateSprintDto,
  ): Promise<SprintDto> {
    return this.sprints.update(member, projectId, sprintId, dto);
  }

  /** Actions, not PATCH status: they have preconditions and side effects. */
  @RequireWorkspaceRole('MEMBER')
  @Post(':sprintId/start')
  @HttpCode(HttpStatus.OK)
  start(
    @CurrentMember() member: WorkspaceMember,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('sprintId', ParseUUIDPipe) sprintId: string,
    @Body() dto: StartSprintDto,
  ): Promise<SprintDto> {
    return this.sprints.start(member, projectId, sprintId, dto);
  }

  @RequireWorkspaceRole('MEMBER')
  @Post(':sprintId/complete')
  @HttpCode(HttpStatus.OK)
  complete(
    @CurrentMember() member: WorkspaceMember,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('sprintId', ParseUUIDPipe) sprintId: string,
    @Body() dto: CompleteSprintDto,
  ): Promise<SprintDto> {
    return this.sprints.complete(member, projectId, sprintId, dto);
  }

  @RequireWorkspaceRole('ADMIN')
  @Delete(':sprintId')
  @HttpCode(HttpStatus.NO_CONTENT)
  delete(
    @CurrentMember() member: WorkspaceMember,
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('sprintId', ParseUUIDPipe) sprintId: string,
  ): Promise<void> {
    return this.sprints.delete(member, projectId, sprintId);
  }
}
