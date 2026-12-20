import { Module } from '@nestjs/common';
import { ProjectsModule } from '../projects/projects.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { SprintsController } from './sprints.controller';
import { SprintsRepository } from './sprints.repository';
import { SprintsService } from './sprints.service';

@Module({
  imports: [WorkspacesModule, ProjectsModule],
  controllers: [SprintsController],
  providers: [SprintsService, SprintsRepository],
  // Tasks check that a sprint belongs to the project before assigning to it.
  exports: [SprintsRepository],
})
export class SprintsModule {}
