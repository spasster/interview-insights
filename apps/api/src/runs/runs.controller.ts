import { Controller, Get, Headers, Param, Post } from '@nestjs/common';
import { RunsService } from './runs.service.js';

@Controller()
export class RunsController {
  constructor(private readonly runs: RunsService) {}

  @Post('studies/:id/runs')
  start(@Param('id') id: string, @Headers('x-run-password') password?: string) {
    return this.runs.start(id, password);
  }

  @Get('runs/:id')
  get(@Param('id') id: string) {
    return this.runs.get(id);
  }

  @Post('runs/:id/resume')
  resume(@Param('id') id: string, @Headers('x-run-password') password?: string) {
    return this.runs.resume(id, password);
  }
}
