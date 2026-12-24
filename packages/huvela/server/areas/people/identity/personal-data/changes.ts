/**
 * Changing personal data: one command whatever the field group and whoever asks.
 *
 * - The person themself: the group's policy decides. `direct` applies at once, `request` opens a
 *   Personal Data Change Request for a holder of the group's Data Class to decide, `hr_only` is
 *   refused. This holds for an HR user changing their own data too: no Grant authorises a write
 *   about oneself.
 * - Anyone else (HR, under a Grant covering the Person and the class): applies at once, with a
 *   reason, and the same record is written already applied.
 *
 * Every change leaves a change request row, every applied change tells the person, and evidence is
 * stored as Documents of the person (the pack may require one). The expected revision is the field
 * group's, as read: a different one is a conflict.
 */
import { eq } from 'drizzle-orm';
import { linkedPersonOf } from '../../../../kernel/access';
import { openCase } from '../../../../kernel/approvals';
import { recordAuditEvent } from '../../../../kernel/audit';
import { type DocumentFile, storeDocument, submitOwnDocument } from '../../../../kernel/documents';
import { type CommandContext, defineCommand } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { personToday } from '../persons/kinds';
import { findPerson } from '../persons/person-rows';
import { authorizeSelf, authorizeStaff } from './about';
import { type ChangeRequestRow, applyRequest, expectRevision, requestSubject } from './apply';
import { FIELD_GROUP_RULES, type FieldGroup, type Policy, isFieldGroup, routeOfChange } from './domain/policy';
import type { ChangeKind } from './domain/requests';
import { refuse } from './errors';
import { changeRequestKind } from './kinds';
import { policyOf } from './policies';
import { type ChangeRequestView, requestFor } from './request-views';
import { CHANGE_REQUEST_TYPE, caseFacts } from './request-type';
import { peopleChangeRequest } from './schema';
import { type PersonServing, servingOf } from './serving';
import { parseValues } from './values';

export interface ChangePersonalDataInput {
  readonly personId: Id;
  readonly group: FieldGroup;
  /** The group's fields (only those that change; emergency contacts as the whole list). */
  readonly values: Readonly<Record<string, unknown>>;
  /** Default `change`; a `correction` replaces what was recorded from the effective date. */
  readonly kind?: ChangeKind;
  /** Default today; the profile and emergency contacts always change from today. */
  readonly effectiveDate?: LocalDate | null;
  /** Photos or scans proving the change, stored as Documents of the person. */
  readonly evidence?: readonly DocumentFile[];
  /** The field group's revision, as read. */
  readonly expectedRevision: string;
  /** The person's note to the decider, or HR's reason for an edit (required then). */
  readonly note?: string | null;
}

export interface ChangeResult {
  /** `applied` at once, or `requested` and waiting for a decision. */
  readonly outcome: 'applied' | 'requested';
  readonly request: ChangeRequestView;
}

/** The Document type evidence of a group is stored under. */
const evidenceType = (group: FieldGroup) => (group === 'address' ? 'proof_of_address' : 'other');

/** Stores the evidence files as Documents of the person: their own upload (left for review), or HR's (issued). */
export async function storeEvidence(ctx: CommandContext, input: { personId: Id; group: FieldGroup; self: boolean; files: readonly DocumentFile[]; serving: PersonServing }): Promise<Id[]> {
  const ids: Id[] = [];
  for (const file of input.files) {
    const type = evidenceType(input.group);
    const stored = input.self
      ? await submitOwnDocument(ctx, { type, file })
      : await storeDocument(ctx, {
          type,
          personId: input.personId,
          ...(input.serving.anchor ? { legalEntityId: input.serving.anchor.legalEntityId } : {}),
          dataClass: 'personal_identity',
          file,
        });
    ids.push(stored.id);
  }
  return ids;
}

const MAX_NOTE = 1000;

/** Opens the Approval Case of a submitted request (a new revision of a returned one restarts it). */
export async function submitToApproval(ctx: CommandContext, row: ChangeRequestRow): Promise<Id> {
  const opened = await openCase(ctx, {
    requestType: CHANGE_REQUEST_TYPE,
    subject: { kind: changeRequestKind, id: row.id, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId },
    revision: String(row.version),
    facts: caseFacts(row),
    ...(row.requesterPersonId ? { requesterPersonId: row.requesterPersonId } : {}),
  });
  if (opened.status === 'not_coverable') throw refuse('domain_rule_violated', 'no_decider');
  return opened.caseId;
}

async function change(ctx: CommandContext, input: ChangePersonalDataInput): Promise<ChangeResult> {
  if (!isFieldGroup(input.group)) throw refuse('invalid_input', 'unknown_group', ['group']);
  const person = await findPerson(ctx, input.personId);
  const group = input.group;
  const rule = FIELD_GROUP_RULES[group];
  const values = parseValues(group, input.values);
  const self = (await linkedPersonOf(ctx)) === person.id;
  const today = personToday(ctx);
  const serving = await servingOf(ctx, person.id, today);
  const policy = await policyOf(ctx, group, serving.bounds);
  const route = routeOfChange({ policy: policy.policy, self });
  if (route === 'refuse') throw refuse('domain_rule_violated', 'hr_only', ['group']);
  const note = input.note?.trim() || null;
  if (note && note.length > MAX_NOTE) throw refuse('invalid_input', 'note_too_long', ['note']);
  if (self) await authorizeSelf(ctx, person.id, rule.dataClass);
  else {
    await authorizeStaff(ctx, person.id, rule.dataClass);
    if (!note) throw refuse('invalid_input', 'reason_required', ['note']);
  }
  await expectRevision(ctx, person.id, group, input.expectedRevision);
  const files = input.evidence ?? [];
  if (route === 'request' && policy.evidenceRequired && files.length === 0) throw refuse('invalid_input', 'evidence_required', ['evidence']);
  const overwrite = rule.storage === 'profile' || rule.storage === 'emergency_contact';
  const effectiveDate = overwrite || !input.effectiveDate ? today : LocalDate.parse(input.effectiveDate);
  const evidence = await storeEvidence(ctx, { personId: person.id, group, self, files, serving });
  const row = await recordChange(ctx, {
    personId: person.id,
    group,
    values: values as Record<string, unknown>,
    kind: input.kind ?? 'change',
    effectiveDate,
    evidence,
    note,
    bySelf: self,
    requesterPersonId: self ? person.id : await linkedPersonOf(ctx),
    route,
    policy: policy.policy,
    expectedRevision: input.expectedRevision,
    serving,
  });
  return { outcome: route === 'request' ? 'requested' : 'applied', request: (await requestFor(ctx, self ? 'self' : 'staff', row.id))! };
}

export interface RecordChangeInput {
  readonly id?: Id;
  readonly personId: Id;
  readonly group: FieldGroup;
  /** Checked against the group's shape. */
  readonly values: Readonly<Record<string, unknown>>;
  readonly kind: ChangeKind;
  readonly effectiveDate: LocalDate;
  readonly evidence: readonly Id[];
  readonly note: string | null;
  readonly bySelf: boolean;
  readonly requesterPersonId: Id | null;
  readonly route: 'apply' | 'request';
  readonly policy: Policy;
  readonly expectedRevision: string;
  readonly serving: PersonServing;
  /** Records a request already decided, without an Approval Case: only for the demo's history. */
  readonly decided?: { readonly state: 'rejected'; readonly comment: string };
  /** Applies without telling the person: only for the demo's initial record. */
  readonly quiet?: boolean;
}

/**
 * Writes a change request row and carries it out: applies it, or submits it for a decision. The
 * caller authorized it (the command above, or the demo, which runs without a Grant).
 */
export async function recordChange(ctx: CommandContext, input: RecordChangeInput): Promise<ChangeRequestRow> {
  const rule = FIELD_GROUP_RULES[input.group];
  const values = parseValues(input.group, input.values) as Record<string, unknown>;
  const id = input.id ?? newId();
  const now = ctx.clock.now();
  const submitted = input.route === 'request';
  const [row] = await ctx.tx.insert(peopleChangeRequest).values({
    id,
    organizationId: ctx.organization.id,
    personId: input.personId,
    relationshipId: input.serving.anchor?.relationshipId ?? null,
    legalEntityId: input.serving.anchor?.legalEntityId ?? null,
    fieldGroup: input.group,
    policy: input.policy,
    kind: input.kind,
    effectiveDate: input.effectiveDate,
    proposedIdentity: rule.dataClass === 'personal_identity' ? values : null,
    proposedDirectory: rule.dataClass === 'directory' ? values : null,
    note: input.note,
    evidence: [...input.evidence],
    expectedRevision: input.expectedRevision,
    requesterUserId: ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? null,
    requesterPersonId: input.requesterPersonId,
    bySelf: input.bySelf,
    state: input.decided?.state ?? (submitted ? 'submitted' : 'draft'),
    submittedAt: submitted ? now : null,
    decisionComment: input.decided?.comment ?? null,
    decidedAt: input.decided ? now : null,
  }).returning();
  await recordAuditEvent(ctx, {
    action: submitted ? 'people.change_request.submitted' : 'people.change_request.recorded',
    subject: requestSubject(row!),
    ...(input.note && !input.bySelf ? { reason: input.note } : {}),
    changes: [{
      table: peopleChangeRequest,
      id,
      fields: [
        { column: peopleChangeRequest.fieldGroup, to: input.group },
        { column: peopleChangeRequest.state, to: row!.state },
        rule.dataClass === 'personal_identity' ? peopleChangeRequest.proposedIdentity : peopleChangeRequest.proposedDirectory,
      ],
    }],
  });
  if (input.decided) return row!;
  if (submitted) {
    const caseId = await submitToApproval(ctx, row!);
    const [opened] = await ctx.tx.update(peopleChangeRequest).set({ approvalCaseId: caseId }).where(eq(peopleChangeRequest.id, id)).returning();
    return opened!;
  }
  return applyRequest(ctx, row!, { reason: input.note ?? `change-request:${id}`, notify: !input.quiet });
}

/**
 * Changes a field group of a Person's personal data: applied at once or requested, as the group's
 * policy and the author decide (see the module comment).
 */
export const changePersonalData = defineCommand('people.changePersonalData', async (ctx, input: ChangePersonalDataInput): Promise<ChangeResult> => change(ctx, input));

/** The signed-in person's own change: `changePersonalData` about the Person linked to them. */
export const changeMyPersonalData = defineCommand('people.changeMyPersonalData', async (ctx, input: Omit<ChangePersonalDataInput, 'personId'>): Promise<ChangeResult> => {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) throw refuse('domain_rule_violated', 'not_linked');
  return change(ctx, { ...input, personId });
});
