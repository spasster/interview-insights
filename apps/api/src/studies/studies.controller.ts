import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { MAX_FILE_BYTES } from '../core/parse.js';
import { DemoRead } from '../demo.guard.js';
import { env } from '../env.js';
import { ZodPipe } from '../zod.pipe.js';
import { DemoService } from './demo.service.js';
import { createStudySchema, setInterviewerSchema, type CreateStudyDto } from './dto.js';
import { MAX_INTERVIEWS, StudiesService } from './studies.service.js';

@Controller()
export class StudiesController {
  constructor(private readonly studies: StudiesService, private readonly demo: DemoService) {}

  @Get('studies')
  @DemoRead('public')
  list() {
    return this.studies.list(env.DEMO_ONLY);
  }

  @Post('studies')
  create(@Body(new ZodPipe(createStudySchema)) dto: CreateStudyDto) {
    return this.studies.create(dto);
  }

  @Post('studies/:id/copy-demo')
  copyDemo(@Param('id') id: string) {
    return this.demo.copy(id);
  }

  @Get('studies/:id')
  @DemoRead('study')
  get(@Param('id') id: string) {
    return this.studies.get(id);
  }

  @Delete('studies/:id')
  @HttpCode(204)
  remove(@Param('id') id: string) {
    return this.studies.remove(id);
  }

  @Post('studies/:id/interviews')
  @UseInterceptors(
    FilesInterceptor('files', MAX_INTERVIEWS, {
      // Размер и формат фронт проверяет до отправки; здесь — страховка от больших запросов.
      limits: { fileSize: MAX_FILE_BYTES },
      defParamCharset: 'utf8',
    }),
  )
  upload(@Param('id') id: string, @UploadedFiles() files: Express.Multer.File[]) {
    return this.studies.upload(id, files);
  }

  @Get('interviews/:id')
  @DemoRead('interviews')
  getInterview(@Param('id') id: string) {
    return this.studies.getInterview(id);
  }

  @Patch('interviews/:id')
  setInterviewer(@Param('id') id: string, @Body(new ZodPipe(setInterviewerSchema)) body: { interviewer: string }) {
    return this.studies.setInterviewer(id, body.interviewer);
  }

  @Delete('interviews/:id')
  @HttpCode(204)
  removeInterview(@Param('id') id: string) {
    return this.studies.removeInterview(id);
  }
}
