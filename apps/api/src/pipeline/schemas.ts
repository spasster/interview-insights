import { z } from 'zod';

export const extractionSchema = z.strictObject({
  observations: z.array(
    z.strictObject({
      turn: z.number().int(),
      quote: z.string(),
      type: z.enum(['pain', 'need', 'behavior']),
      summary: z.string(),
    }),
  ),
});
export type Extraction = z.infer<typeof extractionSchema>;

export const themesSchema = z.strictObject({
  themes: z.array(
    z.strictObject({
      title: z.string(),
      description: z.string(),
      observationIds: z.array(z.string()),
    }),
  ),
});
export type Themes = z.infer<typeof themesSchema>;

export const hypothesesSchema = z.strictObject({
  results: z.array(
    z.strictObject({
      code: z.string(),
      verdict: z.enum(['supported', 'refuted', 'mixed', 'no_data']),
      rationale: z.string(),
      supportIds: z.array(z.string()),
      refuteIds: z.array(z.string()),
    }),
  ),
});
export type HypothesesOut = z.infer<typeof hypothesesSchema>;
