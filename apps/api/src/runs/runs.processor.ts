import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { createLlmClient } from '../llm/factory.js';
import { Pipeline } from '../pipeline/pipeline.js';
import { PrismaService } from '../prisma.service.js';
import { RUNS_QUEUE } from '../queue.js';

/** Отдельный процесс-воркер. Если он упал посреди прогона, BullMQ отдаст задачу снова — прогон продолжится с невыполненного шага. */
@Processor(RUNS_QUEUE, { concurrency: 2 })
export class RunsProcessor extends WorkerHost {
  private readonly logger = new Logger('runs');
  private readonly pipeline: Pipeline;

  constructor(db: PrismaService) {
    super();
    const llm = createLlmClient(db);
    this.logger.log(`LLM: ${llm.provider.name} / ${llm.provider.model}`);
    this.pipeline = new Pipeline(db, llm);
  }

  async process(job: Job<{ runId: string }>) {
    const started = Date.now();
    this.logger.log(`прогон ${job.data.runId}: старт`);
    await this.pipeline.execute(job.data.runId);
    this.logger.log(`прогон ${job.data.runId}: готово за ${Math.round((Date.now() - started) / 1000)} с`);
  }
}
