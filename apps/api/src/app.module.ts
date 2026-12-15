import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { CapabilitiesController } from './capabilities.controller.js';
import { DemoGuard } from './demo.guard.js';
import { PrismaService } from './prisma.service.js';
import { queueImports } from './queue.js';
import { RunsController } from './runs/runs.controller.js';
import { RunsService } from './runs/runs.service.js';
import { DemoService } from './studies/demo.service.js';
import { StudiesController } from './studies/studies.controller.js';
import { StudiesService } from './studies/studies.service.js';

@Module({
  imports: queueImports,
  controllers: [CapabilitiesController, StudiesController, RunsController],
  providers: [PrismaService, StudiesService, DemoService, RunsService, { provide: APP_GUARD, useClass: DemoGuard }],
})
export class AppModule {}
