import { z } from 'zod';

/** Where a problem happened: the server, the page in the browser, or the work of an expert. */
export type ProblemSource = 'server' | 'page' | 'agent';

/** POST /api/problems: what the page noticed. */
export const pageProblemSchema = z.strictObject({
  message: z.string().min(1).max(2000),
  detail: z.string().max(8000).optional(),
  where: z.string().max(200).optional(),
});
export type PageProblem = z.infer<typeof pageProblemSchema>;

/** The same problem, however often it happened. */
export interface ProblemView {
  id: string;
  source: ProblemSource;
  message: string;
  detail: string | null;
  /** The address, screen or task it happened in. */
  where: string | null;
  count: number;
  firstAt: string;
  lastAt: string;
  /** The owner has not marked it as seen. */
  fresh: boolean;
}
