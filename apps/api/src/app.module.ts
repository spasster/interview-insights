import { Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';
import { queueImports } from './queue.js';
import { RunsController } from './runs/runs.controller.js';
import { RunsService } from './runs/runs.service.js';
import { StudiesController } from './studies/studies.controller.js';
import { StudiesService } from './studies/studies.service.js';

@Module({
  imports: queueImports,
  controllers: [StudiesController, RunsController],
  providers: [PrismaService, StudiesService, RunsService],
})
export class AppModule {}
