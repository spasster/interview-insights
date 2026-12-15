import { z } from 'zod';

export const createStudySchema = z.object({
  title: z.string().trim().min(1, 'Нужно название').max(200, 'Название длиннее 200 символов'),
  goal: z.string().trim().max(2000, 'Цель длиннее 2000 символов').optional(),
  hypotheses: z
    .array(z.string().trim().min(1, 'Пустая гипотеза').max(500, 'Гипотеза длиннее 500 символов'))
    .max(10, 'Не больше 10 гипотез')
    .default([]),
});
export type CreateStudyDto = z.infer<typeof createStudySchema>;

export const setInterviewerSchema = z.object({ interviewer: z.string().min(1) });
