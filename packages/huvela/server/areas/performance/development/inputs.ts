/**
 * The shapes the `development` routes accept, as zod schemas. Shape only: every rule is checked by
 * the operations.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { ACTION_STATES, ACTION_TAGS, OBJECTIVE_KINDS, OBJECTIVE_STATES, OWNER_KINDS } from './domain/plans';

const text = (max: number) => z.string().max(max);

export const nothing = z.object({});

export const personRef = z.object({ personId: Id.schema });

export const planRef = z.object({ planId: Id.schema });

export const reviewRef = z.object({ reviewId: Id.schema });

const objective = {
  kind: z.enum(OBJECTIVE_KINDS),
  competencyId: Id.schema.nullish(),
  targetLevel: z.number().int().nullish(),
  referenceKind: text(100).nullish(),
  referenceId: text(200).nullish(),
  text: text(4000).nullish(),
  sourceResultVersionId: Id.schema.nullish(),
};

export const draftInput = z.object({
  personId: Id.schema.nullish(),
  title: text(200),
  targetOn: LocalDate.schema.nullish(),
  objectives: z.array(z.object(objective)).max(30).nullish(),
});

export const objectiveInput = z.object({
  planId: Id.schema,
  objectiveId: Id.schema.nullish(),
  ...objective,
  kind: z.enum(OBJECTIVE_KINDS).optional(),
  state: z.enum(OBJECTIVE_STATES).nullish(),
});

export const actionInput = z.object({
  planId: Id.schema,
  actionId: Id.schema.nullish(),
  kind: text(100).nullish(),
  title: text(200).nullish(),
  objectiveId: Id.schema.nullish(),
  tag: z.enum(ACTION_TAGS).nullish(),
  ownerKind: z.enum(OWNER_KINDS).nullish(),
  ownerPersonId: Id.schema.nullish(),
  dueOn: LocalDate.schema.nullish(),
  ref: text(200).nullish(),
  link: text(2000).nullish(),
  note: text(4000).nullish(),
});

export const progressInput = z.object({
  actionId: Id.schema,
  state: z.enum(ACTION_STATES).nullish(),
  note: text(4000).nullish(),
  link: text(2000).nullish(),
});
