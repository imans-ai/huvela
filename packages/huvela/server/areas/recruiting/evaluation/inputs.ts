/**
 * The shapes the evaluation routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: the entry point checks every rule.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { ON_BEHALF_MEANS } from '../../../kernel/questionnaire';
import { MESSAGE_LOCALES } from '../messages/domain/render';
import { DECISION_OUTCOMES, INTERVIEW_MODES, KIT_QUESTION_KINDS, NO_SHOW_PARTIES } from './domain/model';

const line = z.string().trim().max(500);
const long = z.string().trim().max(4000);
/** A flag of a query string: `true` or `false`. */
const flag = z.union([z.boolean(), z.enum(['true', 'false']).transform(value => value === 'true')]);
/** An answer as the questionnaire engine takes it. */
const answer = z.union([z.number(), z.string().max(5000), z.array(z.string().max(200)).max(50), z.null()]);
const answers = z.record(z.string().max(60), answer);

export const byId = z.object({ id: Id.schema });
export const byCandidacy = z.object({ candidacyId: Id.schema });
/** The Candidacy of `/candidacies/[id]/evaluation`. */
export const evaluationQuery = z.object({ id: Id.schema }).transform(({ id }) => ({ candidacyId: id }));
export const nothing = z.object({});
export const kitsQuery = z.object({ activeOnly: flag.optional() });
export const bindKitInput = z.object({
  id: Id.schema,
  stageId: Id.schema,
  kitVersionId: Id.schema,
  criteria: z.array(z.object({ questionId: z.string().max(20), criterionId: Id.schema })).max(40),
});

export const kitInput = z.object({
  id: Id.schema.nullish(),
  name: z.string().trim().max(200),
  locale: z.enum(MESSAGE_LOCALES).nullish(),
  guidance: long.nullish(),
  active: z.boolean().optional(),
  checklist: z.object({ legalEntityId: Id.schema, pack: z.string().max(64), checklistVersion: z.string().max(64) }).optional(),
  questions: z.array(z.object({ id: z.string().max(20).nullish(), kind: z.enum(KIT_QUESTION_KINDS), text: line, anchors: long.nullish() })).max(40),
});

const when = {
  startsAt: z.string().max(40),
  timeZone: z.string().max(64),
  durationMinutes: z.number().int(),
  mode: z.enum(INTERVIEW_MODES),
  workLocationId: Id.schema.nullish(),
  place: line.nullish(),
  link: line.nullish(),
};

export const scheduleInput = z.object({
  candidacyId: Id.schema,
  stageId: Id.schema.nullish(),
  ...when,
  interviewerPersonIds: z.array(Id.schema).max(20),
  outsideAttendees: z.array(z.string().max(200)).max(10).optional(),
});

export const rescheduleInput = z.object({ id: Id.schema, ...when, reason: long.nullish() });
export const cancelInput = z.object({ id: Id.schema, reason: long });
export const outcomeInput = z.object({ id: Id.schema, outcome: z.enum(['held', 'no_show']), noShowParty: z.enum(NO_SHOW_PARTIES).nullish() });

export const requestInput = z.object({
  candidacyId: Id.schema,
  stageId: Id.schema.nullish(),
  kitId: Id.schema.nullish(),
  evaluatorPersonIds: z.array(Id.schema).max(20),
  interviewId: Id.schema.nullish(),
  dueOn: z.string().max(10).nullish(),
});

export const draftInput = z.object({ id: Id.schema, answers, draftVersion: z.number().int().min(0) });
export const submitInput = z.object({
  id: Id.schema,
  answers,
  onBehalf: z.object({ means: z.enum(ON_BEHALF_MEANS), note: long.nullish() }).nullish(),
});
export const closeRoundInput = z.object({ id: Id.schema, reason: long });

export const decideInput = z.object({
  candidacyId: Id.schema,
  outcome: z.enum(DECISION_OUTCOMES),
  rationale: long.nullish(),
  presentPersonIds: z.array(Id.schema).max(30).optional(),
  sittingOn: z.string().max(10).nullish(),
  conflictNote: long.nullish(),
});
