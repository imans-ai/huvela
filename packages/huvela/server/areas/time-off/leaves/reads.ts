/**
 * The screens' reads of the `leaves` group:
 *
 * - `leaveCases` (Time off › Leaves): sickness, accident and parental absences in the reader's
 *   population with their Benefit Case, Return Case and the conditions HR acts on, computed when
 *   read (the benefit request due, a return not recorded, a certificate waiting).
 * - `leaveDetail` (the leave panel of the absence page): certificates, the Benefit Case, Return
 *   Cases, the parental facts, Protection Facts, the employer-paid days already used, the pack's
 *   open points and, for a holder of clinical access, the clinical record and the earlier spells it
 *   could be linked to.
 * - `myLeaves` (For me › My time off): the person's own certificates, leaves and protections.
 *
 * Every read goes through the access module; a row whose case facts the reader may not see is left
 * out rather than shown empty, since its existence would tell a health fact.
 */
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { readAbsences } from '../absences/access';
import { absenceKind } from '../absences/kinds';
import { timeOffAbsence } from '../absences/schema';
import { readReachSettings } from '../requests';
import { type CertificateQueueItem, certificatesOfAbsence } from './certificates';
import { isSickness, lastDayOf, leaveContext } from './core';
import { type CertificateReviewState, type ReturnCaseReason, type ReturnCaseState, isClosedReturnCase } from './domain/vocabulary';
import { notFound } from './errors';
import { CERTIFICATES, SELF, VIEW, benefitCaseKind, certificateKind, clinicalRecordKind, parentalLeaveKind, returnCaseKind } from './kinds';
import { leavesOf } from './pack';
import type { BenefitState, DenialOutcome, FitnessAnswer, LeaveIssue, ParentRole, ParentalEvent } from './ports';
import { type ProtectionView, readProtections } from './protection';
import { fitnessForReturn } from './return-check';
import { timeOffBenefitCase, timeOffCertificate, timeOffClinicalRecord, timeOffParentalLeave, timeOffReturnCase } from './schema';
import { benefitCaseOf, splitOf } from './sickness';

const LEAVE_CATEGORIES = ['sickness', 'work_accident', 'parental'] as const;

export interface LeaveCase {
  readonly absenceId: Id;
  readonly personId: Id;
  readonly relationshipId: Id;
  readonly personName: string;
  readonly category: 'sickness' | 'work_accident' | 'parental';
  readonly typeCode: string;
  readonly state: 'reported' | 'confirmed';
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate | null;
  readonly expectedEnd: LocalDate | null;
  readonly expectedEndEstimated: boolean;
  readonly actualReturnOn: LocalDate | null;
  readonly benefitCaseId: Id | null;
  readonly benefitState: BenefitState | null;
  readonly benefitDueFrom: LocalDate | null;
  readonly returnCaseState: ReturnCaseState | null;
  readonly certificatesWaiting: number;
  /** Day 16 has come and the benefit is still to be requested. */
  readonly benefitRequestDue: boolean;
  /** The (expected) end has passed and no return is recorded. */
  readonly returnNotRecorded: boolean;
}

export interface LeaveCasesView {
  readonly today: LocalDate;
  readonly items: readonly LeaveCase[];
}

export type LeaveCaseFilter = 'open' | 'benefit_due' | 'return_due' | 'return_cases' | 'all';

type CaseRow = {
  id: Id;
  personId: Id;
  relationshipId: Id;
  legalEntityId: Id;
  category: LeaveCase['category'];
  typeCode: string;
  state: LeaveCase['state'];
  startsOn: LocalDate;
  endsOn: LocalDate | null;
  expectedEnd: LocalDate | null;
  expectedEndEstimated: boolean;
  actualReturnOn: LocalDate | null;
  benefitCaseId: Id | null;
  benefitState: BenefitState | null;
  benefitDueFrom: LocalDate | null;
  returnCaseState: ReturnCaseState | null;
  certificatesWaiting: number;
};

/** Today as the reads decide it: the server's UTC date, refined per Legal Entity where a command needs it. */
const todayOf = (ctx: OperationContext): LocalDate => LocalDate.parse(ctx.clock.now().slice(0, 10));

/** The leave cases of the reader's population, those needing action first. */
export const leaveCases = defineQuery('time-off.leaveCases', async (ctx, input: { filter?: LeaveCaseFilter | null; legalEntityId?: Id | null }): Promise<LeaveCasesView> => {
  const today = todayOf(ctx);
  const filter = input.filter ?? 'open';
  const lookback = LocalDate.addDays(today, -90);
  const rows = await readAbsences<CaseRow>(ctx, {
    capability: VIEW,
    tables: [timeOffAbsence, timeOffBenefitCase],
    fields: {
      benefitCaseId: ['health_occupational'],
      benefitState: ['health_occupational'],
      benefitDueFrom: ['health_occupational'],
      returnCaseState: ['health_occupational'],
      certificatesWaiting: ['health_occupational'],
    },
    describe: { filter, ...(input.legalEntityId ? { legalEntityId: input.legalEntityId } : {}) },
    query: ({ where, select }) => ctx.tx.select({
      id: timeOffAbsence.id,
      personId: timeOffAbsence.personId,
      relationshipId: timeOffAbsence.relationshipId,
      legalEntityId: timeOffAbsence.legalEntityId,
      category: timeOffAbsence.category,
      typeCode: timeOffAbsence.typeCode,
      state: timeOffAbsence.state,
      startsOn: timeOffAbsence.startsOn,
      endsOn: timeOffAbsence.endsOn,
      expectedEnd: timeOffAbsence.expectedEnd,
      expectedEndEstimated: timeOffAbsence.expectedEndEstimated,
      actualReturnOn: timeOffAbsence.actualReturnOn,
      benefitCaseId: timeOffBenefitCase.id,
      benefitState: timeOffBenefitCase.state,
      benefitDueFrom: timeOffBenefitCase.dueFrom,
      returnCaseState: sql<ReturnCaseState | null>`(select ${timeOffReturnCase.state} from ${timeOffReturnCase} where ${timeOffReturnCase.organizationId} = ${timeOffAbsence.organizationId} and ${timeOffReturnCase.absenceId} = ${timeOffAbsence.id} order by ${timeOffReturnCase.createdAt} desc limit 1)`,
      certificatesWaiting: sql<number>`(select count(*)::int from ${timeOffCertificate} where ${timeOffCertificate.organizationId} = ${timeOffAbsence.organizationId} and ${timeOffCertificate.absenceId} = ${timeOffAbsence.id} and ${timeOffCertificate.reviewState} in ('received', 'needs_information'))`,
      ...select,
    }).from(timeOffAbsence)
      .leftJoin(timeOffBenefitCase, and(eq(timeOffBenefitCase.organizationId, timeOffAbsence.organizationId), eq(timeOffBenefitCase.absenceId, timeOffAbsence.id)))
      .where(and(
        eq(timeOffAbsence.organizationId, ctx.organization.id),
        inArray(timeOffAbsence.state, ['reported', 'confirmed']),
        inArray(timeOffAbsence.category, [...LEAVE_CATEGORIES]),
        ...(input.legalEntityId ? [eq(timeOffAbsence.legalEntityId, input.legalEntityId)] : []),
        filter === 'all' ? sql`true` : sql`(${timeOffAbsence.actualReturnOn} is null or ${timeOffAbsence.actualReturnOn} >= ${lookback})`,
        where,
      ))
      .orderBy(desc(timeOffAbsence.startsOn))
      .limit(500) as unknown as Promise<CaseRow[]>,
  });
  const visible = rows.filter(row => !row.accessHidden.includes('category'));
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(visible.map(row => row.personId!))], purpose: 'everyday' });
  const items = visible.map((row): LeaveCase => {
    const last = lastDayOf({ endsOn: row.endsOn ?? null, expectedEnd: row.expectedEnd ?? null });
    return {
      absenceId: row.id,
      personId: row.personId!,
      relationshipId: row.relationshipId!,
      personName: names.get(row.personId!) ?? '',
      category: row.category!,
      typeCode: row.typeCode!,
      state: row.state!,
      startsOn: row.startsOn!,
      endsOn: row.endsOn ?? null,
      expectedEnd: row.expectedEnd ?? null,
      expectedEndEstimated: row.expectedEndEstimated ?? false,
      actualReturnOn: row.actualReturnOn ?? null,
      benefitCaseId: row.benefitCaseId ?? null,
      benefitState: row.benefitState ?? null,
      benefitDueFrom: row.benefitDueFrom ?? null,
      returnCaseState: row.returnCaseState ?? null,
      certificatesWaiting: row.certificatesWaiting ?? 0,
      benefitRequestDue: row.benefitState === 'to_request' && row.benefitDueFrom !== null && row.benefitDueFrom !== undefined && row.benefitDueFrom <= today,
      returnNotRecorded: (row.actualReturnOn ?? null) === null && last !== null && last < today,
    };
  });
  const filtered = items.filter((item) => {
    if (filter === 'benefit_due') return item.benefitRequestDue;
    if (filter === 'return_due') return item.returnNotRecorded;
    if (filter === 'return_cases') return item.returnCaseState !== null && item.returnCaseState !== 'returned' && item.returnCaseState !== 'legal_decision';
    if (filter === 'open') return item.actualReturnOn === null || item.benefitRequestDue || item.certificatesWaiting > 0;
    return true;
  });
  const rank = (item: LeaveCase) => (item.benefitRequestDue ? 0 : item.returnNotRecorded ? 1 : item.certificatesWaiting > 0 ? 2 : 3);
  return { today, items: [...filtered].sort((a, b) => rank(a) - rank(b) || LocalDate.compare(b.startsOn, a.startsOn)) };
});

// ---------------------------------------------------------------------------------------------
// One absence's leave panel

export interface BenefitCaseView {
  readonly id: Id;
  readonly benefitKind: string;
  readonly state: BenefitState;
  readonly dueFrom: LocalDate | null;
  readonly protocol: string | null;
  readonly requestedOn: LocalDate | null;
  readonly decidedOn: LocalDate | null;
  readonly grantedFrom: LocalDate | null;
  readonly grantedUntil: LocalDate | null;
  readonly ceasedOn: LocalDate | null;
  readonly denialOutcome: DenialOutcome | null;
  readonly note: string | null;
  readonly hasEvidence: boolean;
  readonly version: number;
}

export interface ReturnCaseView {
  readonly id: Id;
  readonly state: ReturnCaseState;
  readonly reason: ReturnCaseReason;
  /**
   * While the case is open, occupational health's answer now (`pending`: an exam is scheduled;
   * `unknown`: nothing is, or no area answers); once decided, the answer recorded on the case.
   */
  readonly fitness: FitnessAnswer;
  readonly openedOn: LocalDate;
  readonly decidedOn: LocalDate | null;
  readonly note: string | null;
  readonly version: number;
}

export interface ParentalView {
  readonly id: Id;
  readonly event: ParentalEvent;
  readonly role: ParentRole;
  readonly expectedOn: LocalDate | null;
  readonly eventOn: LocalDate | null;
  readonly extensionRequested: boolean;
  readonly hospitalisationFrom: LocalDate | null;
  readonly dischargedOn: LocalDate | null;
  readonly statutoryDays: number;
  readonly extensionDays: number;
  readonly issues: readonly LeaveIssue[];
  readonly version: number;
}

export interface ClinicalView {
  readonly diagnosisCode: string | null;
  readonly diagnosisAuthorised: boolean;
  readonly continuesAbsenceId: Id | null;
  /** Earlier sickness spells of the relationship that ended within the aggregation window: link candidates. */
  readonly candidates: readonly { readonly absenceId: Id; readonly startsOn: LocalDate; readonly endsOn: LocalDate }[];
}

export interface LeaveDetail {
  readonly absenceId: Id;
  readonly category: string;
  readonly certificates: readonly CertificateQueueItem[];
  readonly benefitCase: BenefitCaseView | null;
  readonly returnCases: readonly ReturnCaseView[];
  readonly parental: ParentalView | null;
  readonly protections: readonly ProtectionView[];
  /** Employer-paid days an earlier, linked spell already used: the consequence of the clinical link, without the link. */
  readonly employerPaidDaysUsed: number;
  /** The pack's open points about the absence's split. */
  readonly issues: readonly LeaveIssue[];
  readonly returnExamRequired: boolean;
  /**
   * The return check: occupational health's answer about the return, asked when a return exam is
   * required or a Return Case is open; `null` otherwise. `pending` and `unknown` stay apart: an
   * exam scheduled, or nothing scheduled.
   */
  readonly returnCheck: { readonly examRequired: boolean; readonly fitness: FitnessAnswer } | null;
  /** Present only for a holder of clinical access. */
  readonly clinical: ClinicalView | null;
  /** The reader may record benefit steps and cases. */
  readonly canManage: boolean;
  /** The reader may review certificates and open their files. */
  readonly canReview: boolean;
}

/** The leave panel of one absence, as the reader may see it. */
export const leaveDetail = defineQuery('time-off.leaveDetail', async (ctx, input: { absenceId: Id }): Promise<LeaveDetail> => {
  const context = await leaveContext(ctx, input.absenceId, { open: false });
  const { absence } = context;
  const self = (await linkedPersonOf(ctx)) === absence.personId;
  const capability = ctx.can(VIEW) ? VIEW : self ? SELF : null;
  if (!capability) throw notFound('time_off_absence');
  if (capability === VIEW) {
    const [visible] = await readAbsences<{ id: Id; category: string }>(ctx, {
      capability: VIEW,
      tables: timeOffAbsence,
      query: ({ where, select }) => ctx.tx.select({ id: timeOffAbsence.id, category: timeOffAbsence.category, ...select }).from(timeOffAbsence)
        .where(and(eq(timeOffAbsence.organizationId, ctx.organization.id), eq(timeOffAbsence.id, absence.id), where)) as unknown as Promise<{ id: Id; category: string }[]>,
    });
    if (!visible || visible.accessHidden.includes('category')) throw notFound('time_off_absence');
  }

  const certificates = await certificatesOfAbsence(ctx, absence.id, ctx.can(CERTIFICATES) ? CERTIFICATES : capability);
  const subject = (table: typeof timeOffBenefitCase | typeof timeOffReturnCase | typeof timeOffParentalLeave) => ({ person: table.personId, relationship: table.relationshipId, legalEntity: table.legalEntityId });

  const benefits = await readWithAccess<BenefitCaseView & { evidenceDocumentId: Id | null }>(ctx, {
    capability,
    subjectKind: benefitCaseKind,
    subject: subject(timeOffBenefitCase),
    tables: timeOffBenefitCase,
    ...(capability === SELF ? { selfOnly: true } : {}),
    query: ({ where, select }) => ctx.tx.select({
      id: timeOffBenefitCase.id,
      benefitKind: timeOffBenefitCase.benefitKind,
      state: timeOffBenefitCase.state,
      dueFrom: timeOffBenefitCase.dueFrom,
      protocol: timeOffBenefitCase.protocol,
      requestedOn: timeOffBenefitCase.requestedOn,
      decidedOn: timeOffBenefitCase.decidedOn,
      grantedFrom: timeOffBenefitCase.grantedFrom,
      grantedUntil: timeOffBenefitCase.grantedUntil,
      ceasedOn: timeOffBenefitCase.ceasedOn,
      denialOutcome: timeOffBenefitCase.denialOutcome,
      note: timeOffBenefitCase.note,
      evidenceDocumentId: timeOffBenefitCase.evidenceDocumentId,
      version: timeOffBenefitCase.version,
      ...select,
    }).from(timeOffBenefitCase).where(and(eq(timeOffBenefitCase.organizationId, ctx.organization.id), eq(timeOffBenefitCase.absenceId, absence.id), where)) as unknown as Promise<(BenefitCaseView & { evidenceDocumentId: Id | null })[]>,
  });
  const benefit = benefits.find(row => !row.accessHidden.includes('state'));

  const returns = await readWithAccess<ReturnCaseView>(ctx, {
    capability,
    subjectKind: returnCaseKind,
    subject: subject(timeOffReturnCase),
    tables: timeOffReturnCase,
    ...(capability === SELF ? { selfOnly: true } : {}),
    query: ({ where, select }) => ctx.tx.select({
      id: timeOffReturnCase.id,
      state: timeOffReturnCase.state,
      reason: timeOffReturnCase.reason,
      fitness: timeOffReturnCase.fitness,
      openedOn: timeOffReturnCase.openedOn,
      decidedOn: timeOffReturnCase.decidedOn,
      note: timeOffReturnCase.note,
      version: timeOffReturnCase.version,
      ...select,
    }).from(timeOffReturnCase).where(and(eq(timeOffReturnCase.organizationId, ctx.organization.id), eq(timeOffReturnCase.absenceId, absence.id), where))
      .orderBy(desc(timeOffReturnCase.createdAt)) as unknown as Promise<ReturnCaseView[]>,
  });

  const parentals = await readWithAccess<ParentalView>(ctx, {
    capability,
    subjectKind: parentalLeaveKind,
    subject: subject(timeOffParentalLeave),
    tables: timeOffParentalLeave,
    ...(capability === SELF ? { selfOnly: true } : {}),
    query: ({ where, select }) => ctx.tx.select({
      id: timeOffParentalLeave.id,
      event: timeOffParentalLeave.event,
      role: timeOffParentalLeave.role,
      expectedOn: timeOffParentalLeave.expectedOn,
      eventOn: timeOffParentalLeave.eventOn,
      extensionRequested: timeOffParentalLeave.extensionRequested,
      hospitalisationFrom: timeOffParentalLeave.hospitalisationFrom,
      dischargedOn: timeOffParentalLeave.dischargedOn,
      statutoryDays: timeOffParentalLeave.statutoryDays,
      extensionDays: timeOffParentalLeave.extensionDays,
      issues: timeOffParentalLeave.issues,
      version: timeOffParentalLeave.version,
      ...select,
    }).from(timeOffParentalLeave).where(and(eq(timeOffParentalLeave.organizationId, ctx.organization.id), eq(timeOffParentalLeave.absenceId, absence.id), where)) as unknown as Promise<ParentalView[]>,
  });
  const parental = parentals.find(row => !row.accessHidden.includes('event'));

  const protections = (await readProtections(ctx, { relationshipIds: [absence.relationshipId], self: capability === SELF, states: ['proposed', 'confirmed', 'ended'] }))
    .filter(item => item.absenceId === absence.id || (item.basis === 'pregnancy' && item.absenceId === null));

  const split = splitOf(context, await benefitCaseOf(ctx, absence.id));
  const last = lastDayOf(absence);
  const leaves = leavesOf(context.entity, absence.startsOn);
  const returnExamRequired = leaves !== null && last !== null && leaves.returnExamRequired({ category: absence.category, startsOn: absence.startsOn, endsOn: last });
  const visibleReturns = returns.filter(row => !row.accessHidden.includes('state'));
  const anyOpen = visibleReturns.some(row => !isClosedReturnCase(row.state!));
  const fitnessNow = returnExamRequired || anyOpen ? await fitnessForReturn(ctx, absence) : null;

  let clinical: ClinicalView | null = null;
  if (ctx.can(CERTIFICATES) && isSickness(absence.category) && await mayKeepClinical(ctx, absence)) clinical = await clinicalOf(ctx, absence.id, absence.relationshipId, absence.startsOn);

  return {
    absenceId: absence.id,
    category: absence.category,
    certificates,
    benefitCase: benefit
      ? {
          id: benefit.id,
          benefitKind: benefit.benefitKind!,
          state: benefit.state!,
          dueFrom: benefit.dueFrom ?? null,
          protocol: benefit.protocol ?? null,
          requestedOn: benefit.requestedOn ?? null,
          decidedOn: benefit.decidedOn ?? null,
          grantedFrom: benefit.grantedFrom ?? null,
          grantedUntil: benefit.grantedUntil ?? null,
          ceasedOn: benefit.ceasedOn ?? null,
          denialOutcome: benefit.denialOutcome ?? null,
          note: benefit.note ?? null,
          hasEvidence: (benefit.evidenceDocumentId ?? null) !== null,
          version: benefit.version!,
        }
      : null,
    returnCases: visibleReturns.map(row => ({
      id: row.id,
      state: row.state!,
      reason: row.reason!,
      fitness: fitnessNow !== null && !isClosedReturnCase(row.state!) ? fitnessNow : row.fitness!,
      openedOn: row.openedOn!,
      decidedOn: row.decidedOn ?? null,
      note: row.note ?? null,
      version: row.version!,
    })),
    parental: parental
      ? {
          id: parental.id,
          event: parental.event!,
          role: parental.role!,
          expectedOn: parental.expectedOn ?? null,
          eventOn: parental.eventOn ?? null,
          extensionRequested: parental.extensionRequested ?? false,
          hospitalisationFrom: parental.hospitalisationFrom ?? null,
          dischargedOn: parental.dischargedOn ?? null,
          statutoryDays: parental.statutoryDays ?? 0,
          extensionDays: parental.extensionDays ?? 0,
          issues: parental.issues ?? [],
          version: parental.version!,
        }
      : null,
    protections,
    employerPaidDaysUsed: absence.employerPaidDaysUsed,
    issues: split?.issues ?? [],
    returnExamRequired,
    returnCheck: fitnessNow === null ? null : { examRequired: returnExamRequired, fitness: fitnessNow },
    clinical,
    canManage: ctx.can('huvela.time_off.manage'),
    canReview: ctx.can(CERTIFICATES),
  };
});

const AGGREGATION_HINT_DAYS = 60;

/** Whether the reader keeps this absence's clinical record: the certificate capability with a Grant carrying `health_clinical` over the person. */
async function mayKeepClinical(ctx: OperationContext, absence: { personId: Id; relationshipId: Id; legalEntityId: Id }): Promise<boolean> {
  return authorize(ctx, {
    capability: CERTIFICATES,
    subject: { personId: absence.personId, relationshipId: absence.relationshipId, legalEntityId: absence.legalEntityId },
    classes: ['health_clinical'],
  }).then(() => true, () => false);
}

async function clinicalOf(ctx: OperationContext, absenceId: Id, relationshipId: Id, startsOn: LocalDate): Promise<ClinicalView | null> {
  type Row = { id: Id; diagnosisCode: string | null; diagnosisAuthorised: boolean; continuesAbsenceId: Id | null };
  const rows = await readWithAccess<Row>(ctx, {
    capability: CERTIFICATES,
    subjectKind: clinicalRecordKind,
    subject: { person: timeOffClinicalRecord.personId, relationship: timeOffClinicalRecord.relationshipId, legalEntity: timeOffClinicalRecord.legalEntityId },
    tables: timeOffClinicalRecord,
    query: ({ where, select }) => ctx.tx.select({
      id: timeOffClinicalRecord.id,
      diagnosisCode: timeOffClinicalRecord.diagnosisCode,
      diagnosisAuthorised: timeOffClinicalRecord.diagnosisAuthorised,
      continuesAbsenceId: timeOffClinicalRecord.continuesAbsenceId,
      ...select,
    }).from(timeOffClinicalRecord).where(and(eq(timeOffClinicalRecord.organizationId, ctx.organization.id), eq(timeOffClinicalRecord.absenceId, absenceId), where)) as unknown as Promise<Row[]>,
  });
  const record = rows[0];
  if (record && record.accessHidden.includes('continuesAbsenceId')) return null;
  const candidates = await readAbsences<{ id: Id; startsOn: LocalDate; endsOn: LocalDate }>(ctx, {
    capability: VIEW,
    tables: timeOffAbsence,
    query: ({ where, select }) => ctx.tx.select({ id: timeOffAbsence.id, startsOn: timeOffAbsence.startsOn, endsOn: sql<LocalDate>`${timeOffAbsence.endsOn}`, ...select }).from(timeOffAbsence).where(and(
      eq(timeOffAbsence.organizationId, ctx.organization.id),
      eq(timeOffAbsence.relationshipId, relationshipId),
      inArray(timeOffAbsence.category, ['sickness', 'work_accident']),
      inArray(timeOffAbsence.state, ['reported', 'confirmed']),
      sql`${timeOffAbsence.id} <> ${absenceId}`,
      sql`${timeOffAbsence.endsOn} < ${startsOn}`,
      sql`${timeOffAbsence.endsOn} >= ${LocalDate.addDays(startsOn, -AGGREGATION_HINT_DAYS)}`,
      where,
    )).orderBy(desc(timeOffAbsence.endsOn)) as unknown as Promise<{ id: Id; startsOn: LocalDate; endsOn: LocalDate }[]>,
  });
  return {
    diagnosisCode: record?.diagnosisCode ?? null,
    diagnosisAuthorised: record?.diagnosisAuthorised ?? false,
    continuesAbsenceId: record?.continuesAbsenceId ?? null,
    candidates: candidates.filter(row => row.startsOn && row.endsOn).map(row => ({ absenceId: row.id, startsOn: row.startsOn!, endsOn: row.endsOn! })),
  };
}

// ---------------------------------------------------------------------------------------------
// The person's own side

export interface MyLeaveAbsence {
  readonly absenceId: Id;
  /** `null` when the person does not hold the class Permission that shows a health type. */
  readonly category: string | null;
  readonly state: 'reported' | 'confirmed';
  readonly startsOn: LocalDate;
  readonly endsOn: LocalDate | null;
  readonly expectedEnd: LocalDate | null;
  /** The certificate is still awaited: told of the absence without one, or asked for more. */
  readonly certificateNeeded: boolean;
}

export interface MyCertificate {
  readonly id: Id;
  readonly absenceId: Id | null;
  readonly receivedAt: string;
  readonly reviewState: CertificateReviewState;
  readonly reviewNote: string | null;
  readonly hasFile: boolean;
}

export interface MyLeaves {
  readonly linked: boolean;
  readonly absences: readonly MyLeaveAbsence[];
  readonly certificates: readonly MyCertificate[];
  readonly protections: readonly ProtectionView[];
  /** How far back the person may tell of an absence with a certificate. */
  readonly noticeReachDays: number;
}

/**
 * The person's own sickness and parental absences of the last months, their certificates and
 * protections. A self-only read: the type, the category and the certificate's facts stay behind
 * their class Permission as everywhere (an employee without `huvela.health_occupational.read` sees
 * their dates); whether an absence is a sickness that still needs a certificate, and where a
 * certificate the person sent stands, are told to the person themself as `time`, since nobody else
 * reads them here and the person gave them.
 */
export const myLeaves = defineQuery('time-off.myLeaves', async (ctx, _input: Record<string, never>): Promise<MyLeaves> => {
  const personId = await linkedPersonOf(ctx);
  const { workerDays: noticeReachDays } = await readReachSettings(ctx);
  if (personId === null) return { linked: false, absences: [], certificates: [], protections: [], noticeReachDays };
  const since = LocalDate.addDays(todayOf(ctx), -180);
  type AbsenceView = {
    id: Id;
    category: string;
    sickness: boolean;
    state: 'reported' | 'confirmed';
    startsOn: LocalDate;
    endsOn: LocalDate | null;
    expectedEnd: LocalDate | null;
    relationshipId: Id;
  };
  const absences = await readWithAccess<AbsenceView>(ctx, {
    capability: SELF,
    subjectKind: absenceKind,
    subject: { person: timeOffAbsence.personId, relationship: timeOffAbsence.relationshipId, legalEntity: timeOffAbsence.legalEntityId },
    tables: timeOffAbsence,
    fields: { sickness: ['time'] },
    selfOnly: true,
    query: ({ where, select }) => ctx.tx.select({
      id: timeOffAbsence.id,
      category: timeOffAbsence.category,
      sickness: sql<boolean>`${timeOffAbsence.category} in ('sickness', 'work_accident')`,
      state: timeOffAbsence.state,
      startsOn: timeOffAbsence.startsOn,
      endsOn: timeOffAbsence.endsOn,
      expectedEnd: timeOffAbsence.expectedEnd,
      relationshipId: timeOffAbsence.relationshipId,
      ...select,
    }).from(timeOffAbsence).where(and(
      eq(timeOffAbsence.organizationId, ctx.organization.id),
      eq(timeOffAbsence.personId, personId),
      inArray(timeOffAbsence.state, ['reported', 'confirmed']),
      inArray(timeOffAbsence.category, [...LEAVE_CATEGORIES]),
      sql`coalesce(${timeOffAbsence.endsOn}, ${timeOffAbsence.expectedEnd}, ${timeOffAbsence.startsOn}) >= ${since}`,
      where,
    )).orderBy(desc(timeOffAbsence.startsOn)) as unknown as Promise<AbsenceView[]>,
  });
  type CertificateRow = { id: Id; absenceId: Id | null; receivedAt: string; status: CertificateReviewState; reviewNote: string | null; hasFile: boolean };
  const certificates = await readWithAccess<CertificateRow>(ctx, {
    capability: SELF,
    subjectKind: certificateKind,
    subject: { person: timeOffCertificate.personId, relationship: timeOffCertificate.relationshipId, legalEntity: timeOffCertificate.legalEntityId },
    tables: timeOffCertificate,
    fields: { status: ['time'], hasFile: ['time'] },
    selfOnly: true,
    query: ({ where, select }) => ctx.tx.select({
      id: timeOffCertificate.id,
      absenceId: timeOffCertificate.absenceId,
      receivedAt: timeOffCertificate.receivedAt,
      status: timeOffCertificate.reviewState,
      reviewNote: timeOffCertificate.reviewNote,
      hasFile: sql<boolean>`${timeOffCertificate.documentId} is not null`,
      ...select,
    }).from(timeOffCertificate).where(and(eq(timeOffCertificate.organizationId, ctx.organization.id), eq(timeOffCertificate.personId, personId), where))
      .orderBy(desc(timeOffCertificate.receivedAt)).limit(20) as unknown as Promise<CertificateRow[]>,
  });
  const mine = certificates.map((row): MyCertificate => ({
    id: row.id,
    absenceId: row.absenceId ?? null,
    receivedAt: row.receivedAt!,
    reviewState: row.status!,
    reviewNote: row.reviewNote ?? null,
    hasFile: row.hasFile ?? false,
  }));
  const relationshipIds = [...new Set(absences.map(row => row.relationshipId!))];
  const own = await people(ctx).relationshipsOf(ctx, { personId, on: todayOf(ctx) });
  const protections = await readProtections(ctx, { relationshipIds: [...new Set([...relationshipIds, ...own.map(item => item.relationshipId)])], self: true });
  return {
    linked: true,
    absences: absences.map((row): MyLeaveAbsence => {
      const certified = mine.filter(certificate => certificate.absenceId === row.id);
      return {
        absenceId: row.id,
        category: row.category ?? null,
        state: row.state!,
        startsOn: row.startsOn!,
        endsOn: row.endsOn ?? null,
        expectedEnd: row.expectedEnd ?? null,
        certificateNeeded: (row.sickness ?? false) && (certified.length === 0 || certified.every(certificate => !certificate.hasFile || certificate.reviewState === 'needs_information' || certificate.reviewState === 'rejected')),
      };
    }),
    certificates: mine,
    protections,
    noticeReachDays,
  };
});

// ---------------------------------------------------------------------------------------------
// Choosing whom a leave is recorded for

export interface LeavePersonMatch {
  readonly personId: Id;
  readonly relationshipId: Id | null;
  readonly displayName: string;
}

/** People matching a name, for HR's leave forms (holders of `huvela.time_off.manage` only). */
export const leavePeople = defineQuery('time-off.leavePeople', async (ctx, input: { text: string }): Promise<readonly LeavePersonMatch[]> => {
  if (!ctx.can('huvela.time_off.manage')) return [];
  const text = input.text.trim();
  if (text.length < 2) return [];
  return people(ctx).search(ctx, { text, on: todayOf(ctx), limit: 20 });
});
