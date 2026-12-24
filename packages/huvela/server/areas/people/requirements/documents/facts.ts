/**
 * What document requirements and completeness read about relationships on a date, batched: the
 * kind and Worker Category, the Job and its pack attributes, the Establishment and work arrangement,
 * the Legal Entity and its country, the Person's nationalities, and which completeness fields hold a
 * value.
 *
 * Read through the relationship core's and the persons group's internals (this area's own data),
 * never through the access module: the callers decide access for their own subject. A draft has no
 * fact rows yet, so its facts come from its hire Movement's proposed values; a confirmed future
 * start is read on its first day.
 */
import { and, eq, gte, inArray, isNull, or } from 'drizzle-orm';
import { packFor } from '../../../../kernel/country';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { WorkArrangement } from '../../../../kernel/people-port';
import { getLegalEntity } from '../../../../kernel/structure';
import { LocalDate } from '../../../../kernel/time';
import { getJob } from '../../../org';
import { civilIdentityTimeline } from '../../identity/persons/civil-identity';
import { schemesFor } from '../../identity/persons/identity';
import { peoplePersonIdentifier } from '../../identity/persons/schema';
import type { RecordState } from '../../relationships/core/domain/status';
import { movementsOf } from '../../relationships/core/movements';
import { factsMany, traitsMany } from '../../relationships/core/reads';
import { peopleRelationship } from '../../relationships/core/schema';
import { ASSIGNMENT_GROUP, REPORTING_LINE_GROUP, WORK_SETTING_GROUP } from '../../relationships/placement/fact-groups';
import type { CompletenessField, FieldPresence } from '../completeness/domain/completeness';
import type { PredicateFacts } from './domain/rules';

export interface RelationshipFacts extends PredicateFacts {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly recordState: RecordState;
  readonly start: LocalDate;
  /** The Worker Category (the kind's default before the contract terms are known). */
  readonly categoryCode: string;
  /** The day the facts were read on (the start, for a future start). */
  readonly readOn: LocalDate;
  /** Which completeness fields hold a value. */
  readonly presence: FieldPresence;
}

interface Placement {
  readonly jobId: Id | null;
  readonly establishmentId: Id | null;
  readonly arrangement: WorkArrangement | null;
  readonly assignment: boolean | null;
  readonly workSetting: boolean | null;
  readonly reportingLine: boolean | null;
}

const UNKNOWN_PLACEMENT: Placement = { jobId: null, establishmentId: null, arrangement: null, assignment: null, workSetting: null, reportingLine: null };

function record(value: unknown): Readonly<Record<string, unknown>> | null {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : null;
}

const idOf = (value: unknown): Id | null => (typeof value === 'string' && value.length > 0 ? value as Id : null);

/** The placement facts of a draft, from the values its hire Movement proposes. */
function draftPlacement(changes: Readonly<Record<string, unknown>>): Placement {
  const assignment = record(changes[ASSIGNMENT_GROUP]);
  const setting = record(changes[WORK_SETTING_GROUP]);
  const line = record(changes[REPORTING_LINE_GROUP]);
  const arrangement = setting?.arrangement;
  return {
    jobId: idOf(assignment?.jobId),
    establishmentId: idOf(setting?.establishmentId),
    arrangement: arrangement === 'on_site' || arrangement === 'hybrid' || arrangement === 'remote' ? arrangement : null,
    assignment: assignment ? idOf(assignment.unitId) !== null && idOf(assignment.jobId) !== null : false,
    workSetting: setting ? idOf(setting.establishmentId) !== null : false,
    reportingLine: line !== null,
  };
}

/** Whether the Person holds every identifier the pack makes primary for the country. */
async function holdsPrimary(ctx: OperationContext, personId: Id, country: string, on: LocalDate): Promise<boolean> {
  const { schemes } = await schemesFor(ctx, country, on);
  const wanted = schemes.filter(scheme => scheme.primary).map(scheme => scheme.code);
  if (wanted.length === 0) return true;
  const held = await ctx.tx.select({ scheme: peoplePersonIdentifier.scheme }).from(peoplePersonIdentifier)
    .where(and(
      eq(peoplePersonIdentifier.organizationId, ctx.organization.id),
      eq(peoplePersonIdentifier.personId, personId),
      inArray(peoplePersonIdentifier.scheme, wanted),
      isNull(peoplePersonIdentifier.correctedAt),
      or(isNull(peoplePersonIdentifier.validTo), gte(peoplePersonIdentifier.validTo, on)),
    ));
  const schemesHeld = new Set(held.map(row => row.scheme));
  return wanted.every(code => schemesHeld.has(code));
}

/** The facts of many relationships on a date; unknown ids are left out. */
export async function relationshipFacts(ctx: OperationContext, input: { relationshipIds: readonly Id[]; date: LocalDate }): Promise<Map<Id, RelationshipFacts>> {
  const ids = [...new Set(input.relationshipIds)];
  const out = new Map<Id, RelationshipFacts>();
  if (ids.length === 0) return out;
  const rows = await ctx.tx.select().from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, ids)));
  const countries = new Map<Id, string>();
  for (const legalEntityId of new Set(rows.map(row => row.legalEntityId))) countries.set(legalEntityId, (await getLegalEntity(ctx, { id: legalEntityId })).country);

  // Read each relationship on the date asked, or on its first day when it starts later.
  const byDate = new Map<LocalDate, Id[]>();
  for (const row of rows) {
    const on = LocalDate.compare(row.startDate, input.date) > 0 ? row.startDate : input.date;
    byDate.set(on, [...(byDate.get(on) ?? []), row.id]);
  }
  const placements = new Map<Id, Placement>();
  const categories = new Map<Id, string>();
  for (const [on, group] of byDate) {
    const facts = await factsMany(ctx, { relationshipIds: group, date: on, groups: [ASSIGNMENT_GROUP, WORK_SETTING_GROUP, REPORTING_LINE_GROUP] });
    const traits = await traitsMany(ctx, { relationshipIds: group, date: on });
    for (const id of group) {
      const view = facts.get(id);
      const assignment = view?.groups[ASSIGNMENT_GROUP];
      const setting = view?.groups[WORK_SETTING_GROUP];
      const line = view?.groups[REPORTING_LINE_GROUP];
      const assignmentValue = assignment?.state === 'known' ? record(assignment.value) : null;
      const settingValue = setting?.state === 'known' ? record(setting.value) : null;
      const arrangement = settingValue?.arrangement;
      placements.set(id, {
        jobId: idOf(assignmentValue?.jobId),
        establishmentId: idOf(settingValue?.establishmentId),
        arrangement: arrangement === 'on_site' || arrangement === 'hybrid' || arrangement === 'remote' ? arrangement : null,
        assignment: assignment?.state === 'known' ? true : assignment?.state === 'not_applicable' ? true : null,
        workSetting: setting?.state === 'known' ? true : setting?.state === 'not_applicable' ? true : null,
        reportingLine: line?.state === 'known' ? true : line?.state === 'not_applicable' ? true : null,
      });
      const category = traits.get(id)?.category;
      if (category) categories.set(id, category);
    }
  }

  const jobAttributes = new Map<string, Readonly<Record<string, unknown>> | null>();
  for (const row of rows) {
    const on = LocalDate.compare(row.startDate, input.date) > 0 ? row.startDate : input.date;
    let placement = placements.get(row.id) ?? UNKNOWN_PLACEMENT;
    if (row.recordState === 'draft') {
      const [hire] = (await movementsOf(ctx, row.id, 'hire')).filter(movement => movement.state === 'draft');
      if (hire) placement = draftPlacement(hire.changes);
    }
    const country = countries.get(row.legalEntityId) ?? 'ZZ';
    let attributes: Readonly<Record<string, unknown>> | null = null;
    if (placement.jobId) {
      const key = `${placement.jobId}:${on}:${country}`;
      if (!jobAttributes.has(key)) {
        const job = await getJob(ctx, { id: placement.jobId, on }).catch(() => null);
        const packData = job?.current?.packData ?? null;
        jobAttributes.set(key, packData ? packData[packFor({ country }).code] ?? {} : null);
      }
      attributes = jobAttributes.get(key) ?? null;
    }
    const civil = await civilIdentityTimeline.at(ctx, { subjectId: row.personId, date: on });
    const identity = civil.state === 'known' ? civil.value : null;
    const presence: Partial<Record<CompletenessField, boolean | null>> = {
      legal_name: identity ? identity.legalName.trim().length > 0 : null,
      start_date: true,
      birth_date: identity ? identity.birthDate !== null : null,
      nationality: identity ? identity.nationalities.length > 0 : null,
      primary_identifier: await holdsPrimary(ctx, row.personId, country, on),
      work_setting: placement.workSetting,
      assignment: placement.assignment,
      reporting_line: placement.reportingLine,
    };
    out.set(row.id, {
      relationshipId: row.id,
      personId: row.personId,
      recordState: row.recordState,
      start: row.startDate,
      readOn: on,
      kind: row.kind,
      category: categories.get(row.id) ?? null,
      categoryCode: categories.get(row.id) ?? row.kind,
      jobId: placement.jobId,
      jobAttributes: attributes,
      establishmentId: placement.establishmentId,
      legalEntityId: row.legalEntityId,
      entityCountry: country,
      nationalities: identity ? identity.nationalities : null,
      arrangement: placement.arrangement,
      presence,
    });
  }
  return out;
}
