/**
 * The Watched Stream `rules.resolution` (ADR 0044): every write that can change what the resolver
 * answers reports itself here, in the writer's own command, so that a Period Lock watching the
 * stream gets a Period Impact even when the write is a row it could not pin (a policy that did not
 * exist when the period closed).
 *
 * The subject of a report is the Legal Entity for writes that reach every relationship of it (a
 * Company Policy, an approved Clause Version, an Establishment's Applicability Decision) and the
 * relationship for writes about one (its own Applicability Decision, an individual agreement). A
 * Resolution names both in its `watches`, so a lock passes them as they are.
 *
 * The same report also publishes `rules.resolution.changed.v1` ("a Rule Parameter change dirties
 * only open periods"): the stream reaches only locked periods, the event lets an owner recompute
 * what is still open (`worktime`'s Day Results). Its data holds references only.
 */
import { z } from 'zod';
import type { CommandContext } from '../http';
import { Id, subjectKinds } from '../ids';
import { defineEventType, publish } from '../outbox';
import { type StreamWatch, defineStream, reportWrite } from '../periods';
import { LocalDate } from '../time';

export const resolutionStream = defineStream('rules.resolution');

/** The kinds of write the rules module reports, as the cause of a Period Impact. */
export type ResolutionWriteKind = 'company_policy_version' | 'clause_version' | 'applicability_decision' | 'individual_agreement';

const WRITE_KINDS = ['company_policy_version', 'clause_version', 'applicability_decision', 'individual_agreement'] as const satisfies readonly ResolutionWriteKind[];

/** The subject kind of the record each kind of write belongs to. */
const SUBJECT_KIND: Readonly<Record<ResolutionWriteKind, string>> = {
  company_policy_version: 'company_policy',
  clause_version: 'agreement_clause',
  applicability_decision: 'applicability_decision',
  individual_agreement: 'individual_agreement',
};

/**
 * Published with every report to the stream: resolutions for `subjectId` (a Legal Entity or a
 * relationship) may have changed from `from` until before `to` (`null`: open-ended).
 */
export const resolutionChanged = defineEventType('rules.resolution.changed.v1', z.object({
  subjectId: Id.schema,
  from: LocalDate.schema,
  to: LocalDate.schema.nullable(),
  writeKind: z.enum(WRITE_KINDS),
  writeId: Id.schema,
}));

/** Reports one write that may change resolutions for the subject from `from` until before `to` (`null`: open-ended). */
export async function reportResolutionWrite(ctx: CommandContext, write: { subjectId: Id; from: LocalDate; to: LocalDate | null; kind: ResolutionWriteKind; id: Id }): Promise<number> {
  await publish(ctx, resolutionChanged, {
    subject: { kind: subjectKinds.parse(SUBJECT_KIND[write.kind]), id: write.id },
    data: { subjectId: write.subjectId, from: write.from, to: write.to, writeKind: write.kind, writeId: write.id },
  });
  return reportWrite(ctx, { stream: resolutionStream.name, subjectId: write.subjectId, from: write.from, to: write.to, cause: { kind: write.kind, id: write.id } });
}

/** What a lock that used a resolution watches: the stream for its Legal Entity and, when there is one, its relationship. */
export function resolutionWatches(legalEntityId: Id, relationshipId: Id | null): StreamWatch[] {
  const watches: StreamWatch[] = [{ stream: resolutionStream.name, subjectId: legalEntityId }];
  if (relationshipId !== null) watches.push({ stream: resolutionStream.name, subjectId: relationshipId });
  return watches;
}
