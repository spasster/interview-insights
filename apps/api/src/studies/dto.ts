import { z } from 'zod';

export const createStudySchema = z.object({
  title: z.string().trim().min(1, 'Нужно название').max(200),
  goal: z.string().trim().max(2000).optional(),
  hypotheses: z.array(z.string().trim().min(1).max(500)).max(10).default([]),
});
export type CreateStudyDto = z.infer<typeof createStudySchema>;

export const setInterviewerSchema = z.object({ interviewer: z.string().min(1) });
