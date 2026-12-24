import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';

const words = z.string().trim().min(1).max(4000);
export const conditionInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('min_months_in_level'), months: z.number().int().min(0).max(600) }),
  z.object({ kind: z.literal('released_result_at_least'), label: words }),
  z.object({ kind: z.literal('expectations_met') }),
  z.object({ kind: z.literal('certifications_held'), codes: z.array(words).min(1).max(30) }),
  z.object({ kind: z.literal('human_check'), label: words }),
]);
export type Condition = z.output<typeof conditionInput>;
export interface Finding {
  id: string;
  kind: Condition['kind'];
  label: string | null;
  state: 'met' | 'not_met' | 'unknown' | 'not_shown';
  date: LocalDate;
  source: 'job_level' | 'performance' | 'competencies' | 'learning' | 'human';
  waiver?: string;
  contested?: true;
}

export const conditionsInput = z.object({ jobId: Id.schema.optional(), levelId: Id.schema.optional(), enabled: z.boolean().optional(), selfNomination: z.boolean().optional(),
  conditions: z.array(conditionInput).max(30).default([]) });
export const factsInput = z.object({ relationshipId: Id.schema, targetJobId: Id.schema, date: LocalDate.schema });
export const nominateInput = factsInput.extend({ justification: words, payProposal: z.unknown().optional() });
export const nominationInput = z.object({ nominationId: Id.schema });
export const withdrawInput = nominationInput.extend({ reason: words });
