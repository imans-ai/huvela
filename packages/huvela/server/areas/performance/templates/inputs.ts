/**
 * The shapes the `templates` routes accept, as zod schemas. Shape only: the definition's grammar
 * and every rule are checked by the commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';

const localized = (max: number) => z.record(z.string().min(2).max(12), z.string().max(max));

export const nothing = z.object({});

export const ratingScaleInput = z.object({
  family: z.string().trim().min(1).max(40),
  name: localized(200),
  labels: z.array(z.object({
    code: z.string().trim().min(1).max(40),
    name: localized(200),
    description: localized(200).optional(),
    from: z.string().trim().max(6),
  })).min(2).max(7),
  comparableWithPrevious: z.boolean().optional(),
});

export const templateDraftInput = z.object({
  code: z.string().trim().min(1).max(40),
  name: localized(200),
  description: localized(2000).nullish(),
  definition: z.record(z.string(), z.unknown()),
});

export const templateDraftChange = templateDraftInput.extend({ templateId: Id.schema });

export const templateRef = z.object({ templateId: Id.schema });

export const previewQuery = z.object({ templateId: Id.schema, relation: z.enum(['self', 'manager']) });

const offset = z.number().int().min(-730).max(730);

export const programmeInput = z.object({
  name: z.string().max(120),
  templateId: Id.schema,
  anchor: z.object({ kind: z.string().max(40), parameters: z.record(z.string(), z.unknown()).optional() }).nullish(),
  offsets: z.object({
    opens: offset,
    answeringDue: offset,
    answeringCutoff: offset,
    conclusionDue: offset,
    releaseFrom: offset,
    releaseUntil: offset,
  }).nullish(),
  rule: z.object({
    predicates: z.array(z.record(z.string(), z.unknown())).max(40).optional(),
    minDaysSinceAdmission: z.number().int().min(0).max(3650).nullish(),
    include: z.array(Id.schema).max(500).optional(),
    exclude: z.array(Id.schema).max(500).optional(),
  }).optional(),
  preset: z.string().max(40).nullish(),
});

export const programmeChange = programmeInput.omit({ preset: true }).extend({ programmeId: Id.schema });

export const programmeRef = z.object({ programmeId: Id.schema });

export const programmeStateInput = z.object({ programmeId: Id.schema, state: z.enum(['draft', 'active', 'paused', 'retired']) });
