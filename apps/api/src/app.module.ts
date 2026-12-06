import { Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';
import { StudiesController } from './studies/studies.controller.js';
import { StudiesService } from './studies/studies.service.js';

@Module({
  controllers: [StudiesController],
  providers: [PrismaService, StudiesService],
})
export class AppModule {}
