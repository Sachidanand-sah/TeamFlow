import { Controller, Get } from '@nestjs/common';
import { DashboardDto } from '@teamflow/shared';
import { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { DashboardService } from './dashboard.service';

/**
 * Protected by the global JwtAuthGuard (no @Public()).
 *
 * WHY no WorkspaceRoleGuard: this route is not scoped to one workspace and takes no
 * workspace id. The service reads only the caller's own memberships, so every role,
 * VIEWER included, sees exactly the workspaces it already has read access to.
 */
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  get(@CurrentUser() user: AuthenticatedUser): Promise<DashboardDto> {
    return this.dashboard.get(user.id);
  }
}
