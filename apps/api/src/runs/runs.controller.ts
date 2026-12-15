import { Body, Controller, Get, Headers, Param, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { DemoRead } from '../demo.guard.js';
import { ZodPipe } from '../zod.pipe.js';
import { RunsService } from './runs.service.js';

const reviewSchema = z.strictObject({ excluded: z.boolean() });

@Controller()
export class RunsController {
  constructor(private readonly runs: RunsService) {}

  @Post('studies/:id/runs')
  start(@Param('id') id: string, @Headers('x-run-password') password?: string) {
    return this.runs.start(id, password);
  }

  @Get('runs/:id')
  @DemoRead('runs')
  get(@Param('id') id: string) {
    return this.runs.get(id);
  }

  @Patch('runs/:id/observations/:observationId')
  review(
    @Param('id') runId: string,
    @Param('observationId') observationId: string,
    @Body(new ZodPipe(reviewSchema)) body: z.infer<typeof reviewSchema>,
  ) {
    return this.runs.setExcluded(runId, observationId, body.excluded);
  }

  @Post('runs/:id/resume')
  resume(@Param('id') id: string, @Headers('x-run-password') password?: string) {
    return this.runs.resume(id, password);
  }
}
