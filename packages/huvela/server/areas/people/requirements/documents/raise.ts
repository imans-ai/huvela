/**
 * From a missing or expiring required document to a document request: the request of the
 * `documents` kernel, a Task for the person (a one-item Checklist of the `tasks` kernel whose
 * evidence is that request) and an alert for HR (holders of the HR generalist profile over the
 * relationship), never anything for the line manager.
 *
 * When it happens:
 *
 * - `at_confirmation` and `before_start` requirements: when a relationship that starts no more
 *   than `RECENT_START_DAYS` before today is confirmed (`people.relationship.confirmed.v1`); a
 *   `before_start` request is due the given days before the first day, or at once when that day
 *   has passed.
 * - `before_expiry` and `every_months` requirements: the due work `people.documentRenewal`,
 *   scheduled when a Document of the type is accepted (`reviewDocument`) or found in force at
 *   confirmation, the lead time before its expiry or renewal date.
 * - On demand: `requestMissingDocuments` (HR, from the Documents tab or the completeness list) for
 *   every requirement still missing, invalid or expiring.
 *
 * A requirement that already has an open or submitted request, or that is held outside Huvela, opens
 * nothing. Handlers re-evaluate and are idempotent.
 */
import { z } from 'zod';
import { profileHolders } from '../../../../kernel/access';
import { recordAuditEvent } from '../../../../kernel/audit';
import { openRequestFor } from '../../../../kernel/documents';
import { HuvelaError } from '../../../../kernel/errors';
import { type CommandContext, defineCommand } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { type Recipient, defineNotificationType, emit } from '../../../../kernel/notifications';
import type { OutboxEvent } from '../../../../kernel/outbox';
import { type DueWork, defineWorkKind, schedule } from '../../../../kernel/scheduler';
import { getLegalEntity } from '../../../../kernel/structure';
import { instantiateChecklist, linkEvidence, publishTemplateVersion } from '../../../../kernel/tasks';
import { LocalDate } from '../../../../kernel/time';
import { authorizeAboutRelationship } from '../../relationships/core/access';
import { relationshipKind } from '../../relationships/core/kinds';
import { findRelationship } from '../../relationships/core/rows';
import { type TriggerKind, isOpenState, leadDaysOf } from './domain/rules';
import { type Evaluated, type RequirementStatus, evaluateRequirements, policyFrom } from './evaluation';
import { refuse } from './errors';
import { MANAGE, requirementsToday } from './kinds';

/** The Access Profile whose holders hear of a missing document (the session log's "HR"). */
export const HR_PROFILE = 'hr_generalist';

/** The page HR opens from the alert: the Person Record on the Documents tab. */
export const DOCUMENTS_TAB = 'requirements-documents.documents';

/** To HR: a required document of a person was asked for (never to the manager). */
export const documentMissingType = defineNotificationType({
  key: 'people.document_missing',
  labelKey: 'huvela.people.requirements_documents.notifications.missing.label',
  descriptionKey: 'huvela.people.requirements_documents.notifications.missing.description',
  titleKey: 'huvela.people.requirements_documents.notifications.missing.title',
  bodyKey: 'huvela.people.requirements_documents.notifications.missing.body',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { dueOn: null, personId: null },
  capability: 'huvela.people.view',
  link: ({ params }) => (typeof params.personId === 'string' ? `/huvela/people/${params.personId}?tab=${DOCUMENTS_TAB}` : null),
});

/** The renewal of a Document in force: due the lead time before its expiry or renewal date. */
export const documentRenewalWork = defineWorkKind('people.documentRenewal', z.object({ relationshipId: z.string().uuid(), type: z.string().min(1).max(64) }));

const TYPE_KEY = /^[a-z][a-z0-9_]*$/;

/** The one-item template of a document Task for a type, published again only when it changes. */
async function documentTemplate(ctx: CommandContext, type: string): Promise<Id> {
  const key = TYPE_KEY.test(type) ? type : 'other';
  const version = await publishTemplateVersion(ctx, {
    key: `people.document_request.${key}`,
    name: 'Send a document',
    nameKey: 'huvela.people.requirements_documents.tasks.template',
    definition: {
      items: [{
        key: 'send_document',
        title: 'Send the document',
        titleKey: 'huvela.people.requirements_documents.tasks.send',
        owner: { kind: 'participant', role: 'person' },
        evidence: { kind: 'document', documentType: type },
      }],
      fallback: { kind: 'profile_holders', profile: HR_PROFILE },
    },
  });
  return version.id;
}

/**
 * Opens the request of one requirement for a relationship, with the person's Task and the HR alert.
 * The caller decided that it applies, is not satisfied and has no open request. The request is
 * opened first: it is the step that may be refused (a calendar without coverage, a relationship the
 * people port does not know yet), and it refuses before anything is written.
 */
async function openFor(ctx: CommandContext, evaluated: Evaluated, status: RequirementStatus, due: { anchor: LocalDate; days: number }): Promise<Id> {
  const request = await openRequestFor(ctx, {
    type: status.type,
    relationshipId: evaluated.relationshipId,
    dataClass: status.dataClass,
    due: { kind: 'relative', amount: due.days, unit: 'calendar_days', direction: 'after' },
    anchor: due.anchor,
  });
  const templateVersionId = await documentTemplate(ctx, status.type);
  const checklist = await instantiateChecklist(ctx, {
    templateVersionId,
    anchor: due.anchor,
    subject: { kind: relationshipKind, id: evaluated.relationshipId, personId: evaluated.personId, relationshipId: evaluated.relationshipId, legalEntityId: evaluated.legalEntityId },
    participants: { person: [{ personId: evaluated.personId, userId: null }] },
  });
  const taskId = checklist.tasks[0]?.taskId ?? null;
  if (taskId) await linkEvidence(ctx, { taskId, evidence: { kind: 'document', requestId: request.id } });
  const holders = await profileHolders(ctx, { profile: HR_PROFILE, subjects: [{ legalEntityId: evaluated.legalEntityId, relationshipId: evaluated.relationshipId }], dataClass: status.dataClass });
  // Never the person themselves, and never the line manager: only HR holders hear of it.
  const recipients = holders
    .filter(holder => holder.personId !== evaluated.personId)
    .map((holder): Recipient => (holder.personId ? { personId: holder.personId } : { userId: holder.userId }));
  if (recipients.length > 0) {
    await emit(ctx, {
      type: documentMissingType,
      recipients,
      subject: { kind: relationshipKind, id: evaluated.relationshipId, personId: evaluated.personId, relationshipId: evaluated.relationshipId, legalEntityId: evaluated.legalEntityId },
      params: { dueOn: request.dueOn, personId: evaluated.personId },
      key: `people.document_missing:${request.id}`,
    });
  }
  await recordAuditEvent(ctx, {
    action: 'people.document_requirement.requested',
    subject: { kind: relationshipKind, id: evaluated.relationshipId, personId: evaluated.personId, legalEntityId: evaluated.legalEntityId, employmentRelationshipId: evaluated.relationshipId },
    reason: status.key,
  });
  return request.id;
}

/** When a request opened now for a requirement is due: the anchor and the days after it. */
function dueOf(status: RequirementStatus, evaluated: Evaluated, today: LocalDate): { anchor: LocalDate; days: number } {
  if (status.trigger.kind === 'before_start') {
    const deadline = LocalDate.addDays(evaluated.facts.start, -status.trigger.days);
    return { anchor: today, days: LocalDate.compare(deadline, today) > 0 ? Math.min(LocalDate.daysBetween(today, deadline), status.dueDays) : 0 };
  }
  return { anchor: today, days: status.dueDays };
}

/**
 * Typed refusals a reaction skips instead of failing the delivery: a calendar without coverage, a
 * relationship the people port cannot place yet, a type the Organization removed from its Catalog.
 */
const SKIPPABLE = ['stale_dataset', 'invalid_input', 'unsupported', 'not_found'] as const;

/**
 * Opens the requests a relationship's open requirements call for, for the triggers given (all when
 * `null`). Returns the ids of the requests opened.
 */
export async function raiseRequests(ctx: CommandContext, input: { relationshipId: Id; triggers: readonly TriggerKind[] | null; tolerant?: boolean }): Promise<Id[]> {
  const today = requirementsToday(ctx);
  const evaluated = (await evaluateRequirements(ctx, { relationshipIds: [input.relationshipId], date: today })).get(input.relationshipId);
  if (!evaluated || evaluated.facts.recordState === 'cancelled') return [];
  const opened: Id[] = [];
  for (const status of evaluated.statuses) {
    if (!isOpenState(status.state) || status.state === 'unverified' || status.request !== null) continue;
    if (input.triggers !== null && !input.triggers.includes(status.trigger.kind)) continue;
    try {
      opened.push(await openFor(ctx, evaluated, status, dueOf(status, evaluated, today)));
    }
    catch (error) {
      // From a reaction or due work, a request the calendar or the people port cannot place yet is
      // left for HR: the requirement still reads as missing and "ask for missing documents" retries.
      if (input.tolerant && SKIPPABLE.some(code => HuvelaError.is(error, code))) continue;
      throw error;
    }
  }
  return opened;
}

/** Opens the request of one type for a relationship when its requirement is open and has none (the demo, HR's action on one row). */
export async function raiseRequest(ctx: CommandContext, input: { relationshipId: Id; type: string }): Promise<Id | null> {
  const today = requirementsToday(ctx);
  const evaluated = (await evaluateRequirements(ctx, { relationshipIds: [input.relationshipId], date: today })).get(input.relationshipId);
  const status = evaluated?.statuses.find(item => item.type === input.type && isOpenState(item.state) && item.state !== 'unverified' && item.request === null);
  if (!evaluated || !status) return null;
  return openFor(ctx, evaluated, status, dueOf(status, evaluated, today));
}

/** Schedules the renewal of every Document in force a relationship's requirements track. */
export async function watchRenewals(ctx: CommandContext, relationshipId: Id): Promise<void> {
  const today = requirementsToday(ctx);
  const evaluated = (await evaluateRequirements(ctx, { relationshipIds: [relationshipId], date: today })).get(relationshipId);
  if (!evaluated) return;
  const entity = await getLegalEntity(ctx, { id: evaluated.legalEntityId });
  for (const status of evaluated.statuses) {
    if (status.documentId === null || status.renewOn === null) continue;
    const policy = policyFrom(evaluated.policies, status.type);
    const requirement = evaluated.requirements.find(item => item.key === status.key);
    if (!requirement) continue;
    const due = LocalDate.addDays(status.renewOn, -leadDaysOf(requirement, policy));
    await schedule(ctx, documentRenewalWork, {
      subject: { kind: relationshipKind, id: relationshipId },
      key: `document-renewal:${relationshipId}:${status.type}`,
      due: { date: LocalDate.compare(due, today) < 0 ? today : due, timeZone: entity.timeZone },
      payload: { relationshipId, type: status.type },
    });
  }
}

/** The renewal falls due: a request is opened when the requirement still applies and is expiring or invalid. */
export async function onDocumentRenewal(ctx: CommandContext, work: DueWork<{ relationshipId: string; type: string }>): Promise<void> {
  const relationshipId = work.payload.relationshipId as Id;
  const today = requirementsToday(ctx);
  const evaluated = (await evaluateRequirements(ctx, { relationshipIds: [relationshipId], date: today })).get(relationshipId);
  if (!evaluated || evaluated.facts.recordState !== 'confirmed') return;
  for (const status of evaluated.statuses) {
    if (status.type !== work.payload.type || status.request !== null) continue;
    if (status.state !== 'expiring' && status.state !== 'invalid') continue;
    try {
      await openFor(ctx, evaluated, status, { anchor: today, days: status.dueDays });
    }
    catch (error) {
      if (!SKIPPABLE.some(code => HuvelaError.is(error, code))) throw error;
    }
  }
}

/**
 * How long before its confirmation a relationship may have started and still get its requests
 * opened by itself: recording people who have worked for years (a late registration, an existing
 * workforce) asks nothing by itself; HR asks with "ask for missing documents".
 */
export const RECENT_START_DAYS = 30;

/** A relationship was confirmed: open the requests asked at confirmation and before the start, and watch the Documents already in force. */
export async function onRelationshipConfirmed(ctx: CommandContext, event: OutboxEvent<{ relationshipId: Id }>): Promise<void> {
  const row = await findRelationship(ctx, event.data.relationshipId).catch(() => null);
  if (!row || row.recordState !== 'confirmed') return;
  const recent = LocalDate.compare(row.startDate, LocalDate.addDays(requirementsToday(ctx), -RECENT_START_DAYS)) >= 0;
  if (recent) await raiseRequests(ctx, { relationshipId: row.id, triggers: ['at_confirmation', 'before_start'], tolerant: true });
  await watchRenewals(ctx, row.id);
}

export interface RequestMissingInput {
  readonly relationshipId: Id;
}

/**
 * Asks for every document a relationship still needs (missing, invalid or expiring, with no request
 * open), whatever its trigger: HR's action from the Documents tab and the completeness list.
 * Returns how many requests were opened.
 */
export const requestMissingDocuments = defineCommand('people.requestMissingDocuments', async (ctx, input: RequestMissingInput): Promise<{ readonly opened: number }> => {
  const row = await findRelationship(ctx, input.relationshipId);
  await authorizeAboutRelationship(ctx, { capability: MANAGE, relationship: row, classes: ['employment'] });
  if (row.recordState === 'cancelled') throw refuse('domain_rule_violated', 'relationship_cancelled');
  const opened = await raiseRequests(ctx, { relationshipId: row.id, triggers: null });
  await recordAuditEvent(ctx, {
    action: 'people.document_requirement.missing_requested',
    subject: { kind: relationshipKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.id },
    reason: `opened:${opened.length}`,
  });
  return { opened: opened.length };
});
