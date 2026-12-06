import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { PrismaService } from './prisma.service.js';
import { queueImports } from './queue.js';
import { RunsProcessor } from './runs/runs.processor.js';

@Module({ imports: queueImports, providers: [PrismaService, RunsProcessor] })
class WorkerModule {}

const app = await NestFactory.createApplicationContext(WorkerModule);
app.enableShutdownHooks();
