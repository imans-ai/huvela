/**
 * The shapes the `structure` group's routes accept, as zod schemas (the screens mirror them in their
 * forms). Shape only: every rule is checked by the commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { CAREER_TRACKS, REPORTING_MODES, REQUIREMENT_STRENGTHS } from './schema';

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullish();
const flag = z.enum(['true', 'false']).optional().transform(value => value === 'true');
const kind = z.enum(['change', 'correction']).optional();
const reason = optionalText(500);
const packData = z.record(z.string(), z.record(z.string(), z.unknown())).nullish();

export const unitInput = z.object({
  name: text(200),
  parentId: Id.schema.nullable(),
  typeCode: text(64),
  defaultCostCentreId: Id.schema.nullish(),
  legalEntityId: Id.schema.nullish(),
  validFrom: LocalDate.schema,
  reason,
});

export const unitChange = unitInput.extend({ id: Id.schema, kind });

export const unitClose = z.object({ id: Id.schema, on: LocalDate.schema, reason });

export const unitTreeQuery = z.object({ on: LocalDate.schema.optional(), legalEntityId: Id.schema.optional() });

export const recordQuery = z.object({ id: Id.schema, on: LocalDate.schema.optional() });

const strength = z.enum(REQUIREMENT_STRENGTHS);
const requirementLine = z.object({ name: z.string().max(200), level: z.string().max(60).nullable(), strength });
const requirements = z.object({
  education: z.object({ code: z.string().max(64), strength }).nullable(),
  experienceMonths: z.object({ months: z.number().int(), strength }).nullable(),
  certifications: z.array(requirementLine).max(30),
  licences: z.array(requirementLine).max(30),
  languages: z.array(requirementLine).max(30),
}).nullish();

export const jobInput = z.object({
  code: text(32),
  title: text(200),
  description: optionalText(2000),
  usableAsFunction: z.boolean().optional(),
  familyId: Id.schema.nullish(),
  levelId: Id.schema.nullish(),
  summary: optionalText(2000),
  responsibilities: z.array(z.string().max(500)).max(30).nullish(),
  requirements,
  workingConditions: optionalText(2000),
  internallyVisible: z.boolean().optional(),
  packData,
  legalEntityId: Id.schema.nullish(),
  validFrom: LocalDate.schema,
  reason,
});

export const jobChange = jobInput.extend({ id: Id.schema, kind });

export const jobDeactivation = z.object({ id: Id.schema, on: LocalDate.schema, reason });

export const jobsQuery = z.object({
  on: LocalDate.schema.optional(),
  legalEntityId: Id.schema.optional(),
  usableAsFunction: flag,
  includeInactive: flag,
  /** Left out: every Job; `true` or `false`: only the Jobs visible, or hidden, internally. */
  internallyVisible: z.enum(['true', 'false']).optional().transform(value => (value === undefined ? undefined : value === 'true')),
});

export const jobFamilyInput = z.object({
  code: text(32),
  name: text(200),
  description: optionalText(2000),
  parentId: Id.schema.nullish(),
  activeFrom: LocalDate.schema.nullish(),
  activeUntil: LocalDate.schema.nullish(),
});

export const jobFamilyChange = jobFamilyInput.extend({ id: Id.schema });

export const jobLevelInput = z.object({
  code: text(32),
  name: text(200),
  track: z.enum(CAREER_TRACKS),
  rankInTrack: z.number().int(),
  comparableRank: z.number().int().nullish(),
  scopeText: optionalText(2000),
  activeFrom: LocalDate.schema.nullish(),
  activeUntil: LocalDate.schema.nullish(),
});

export const jobLevelChange = jobLevelInput.extend({ id: Id.schema });

export const architectureQuery = z.object({ on: LocalDate.schema.optional(), includeInactive: flag });

export const ladderInput = z.object({
  familyId: Id.schema,
  baseTitle: text(200),
  codePrefix: z.string().trim().min(1).max(20),
  levels: z.array(z.object({ levelId: Id.schema, title: text(200) })).min(1).max(12),
  legalEntityId: Id.schema.nullish(),
  packData,
  validFrom: LocalDate.schema,
});

export const costCentreInput = z.object({
  code: text(32),
  name: text(200),
  parentId: Id.schema.nullish(),
  legalEntityId: Id.schema.nullish(),
  activeFrom: LocalDate.schema.nullish(),
  activeUntil: LocalDate.schema.nullish(),
});

export const costCentreChange = costCentreInput.extend({ id: Id.schema });

export const costCentresQuery = z.object({ on: LocalDate.schema.optional(), legalEntityId: Id.schema.optional(), includeInactive: flag });

export const settingsChange = z.object({ defaultReportingMode: z.enum(REPORTING_MODES) });

export const onQuery = z.object({ on: LocalDate.schema.optional() });

export const nothing = z.object({});
