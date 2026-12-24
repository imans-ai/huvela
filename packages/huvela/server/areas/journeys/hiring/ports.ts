/**
 * Ports declared by operation group `hiring` of the `journeys` area (ADR 0075, ADR 0083).
 * Re-exported by the area's `ports.ts`. The Collection Section and kit item registries the case
 * reads are the engine group's (`registerCollectionSection`, `registerKitItem`).
 *
 * - **The admission exam** (`serveAdmissionExam`): what occupational health answers about the exam
 *   a relationship needs before its first day (`fit`, `not_fit`, `pending`, `not_required`,
 *   `unknown`). Cleared to Start reads it; equipment and interviews never do (ADR 0083). Until the
 *   occupational health area serves it, an employee's exam is `unknown`, which is never cleared;
 *   the other kinds need none.
 * - **Start checks** (`registerStartCheck`): what another area knows stands before the first day
 *   (the admission filing, the work schedule), each as reasons. Registered from composition files.
 * - **The recruiting hand-over** (`RecruitingHandover`, ADR 0075): the shape of `start`, `amend`
 *   and `cancel` that this group implements (`recruitingHandover`) and recruiting wires to its port
 *   `recruiting.handover`; each runs in the accepting transaction.
 *
 * Every registration returns its unregistration, for tests.
 */
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { definePort } from '../../../kernel/country';
import type { Id } from '../../../kernel/ids';
import type { RelationshipFacts, RelationshipKind } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import type { ContractTermsInput } from '../../people';
import type { KitItemDefinition } from '../engine/ports';
import type { ClearanceReason, ExamState } from './domain/model';

export type { ClearanceReason, ClearanceTopic, ExamState } from './domain/model';

export interface HiringKitQuestion {
  readonly kind: RelationshipKind;
  readonly facts: Pick<RelationshipFacts, 'arrangement' | 'workerCategory'> | null;
}

export interface HiringPort {
  kitFor(question: HiringKitQuestion): readonly KitItemDefinition[];
}

export const hiringPort = definePort<HiringPort>({
  name: 'journeys.hiring', statutory: false, labelKey: 'huvela.journeys.hiring.kit.title',
});

/** The relationship a start question is about. */
export interface StartSubject {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly kind: RelationshipKind;
  readonly start: LocalDate;
}

/** The kinds that need an admission exam when nobody serves the port (not an intern, a contractor or an external worker). */
export const EXAM_KINDS: readonly RelationshipKind[] = ['employee'];

export interface AdmissionExamPort {
  examFor(ctx: OperationContext, subject: StartSubject): Promise<ExamState>;
}

let examPort: AdmissionExamPort | null = null;

/** Serves the admission exam, from occupational health's composition file; one at a time. */
export function serveAdmissionExam(port: AdmissionExamPort): () => void {
  if (examPort && examPort !== port) throw new TypeError('The admission exam is already served');
  examPort = port;
  return () => {
    if (examPort === port) examPort = null;
  };
}

/** The exam answer for a relationship: the served port's, or `unknown` for a kind that needs one. */
export async function admissionExamOf(ctx: OperationContext, subject: StartSubject): Promise<ExamState> {
  if (examPort) return examPort.examFor(ctx, subject);
  return EXAM_KINDS.includes(subject.kind) ? 'unknown' : 'not_required';
}

/** What another area knows stands before the first day; its reasons never carry a fact the reader may not see. */
export interface StartCheck {
  /** `<module folder>.<snake_case>`. */
  readonly key: string;
  readonly owner: string;
  check(ctx: OperationContext, subject: StartSubject): Promise<readonly ClearanceReason[]>;
}

const START_KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
const startChecks = new Map<string, StartCheck>();

export function registerStartCheck(check: StartCheck): () => void {
  if (!START_KEY.test(check.key) || check.key.split('.')[0] !== check.owner) throw new TypeError(`A start check key is <owner folder>.<snake_case>, not "${check.key}"`);
  if (startChecks.has(check.key)) throw new TypeError(`The start check ${check.key} is already registered`);
  startChecks.set(check.key, check);
  return () => {
    if (startChecks.get(check.key) === check) startChecks.delete(check.key);
  };
}

export const registeredStartChecks = (): readonly StartCheck[] => [...startChecks.values()];

/** What an accepted offer hands over (ADR 0075): never evaluations, notes or expected pay. */
export interface HandoverStartInput {
  /** The offer, with its revision: the case is idempotent on the offer. */
  readonly offerId: string;
  readonly revision: number;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly kind: RelationshipKind;
  readonly start: LocalDate;
  /** The contract terms and the other fact groups of the hire, as the people area's draft takes them. */
  readonly contractTerms?: ContractTermsInput | null;
  readonly facts?: Readonly<Record<string, unknown>> | null;
  /** The expected line manager. */
  readonly hiringManagerPersonId?: Id | null;
  /** Documents the candidate supplied (the CV, the offer letter), which move to the personnel record. */
  readonly documentIds?: readonly Id[];
}

export interface HandoverAmendInput {
  readonly offerId: string;
  readonly revision: number;
  /** A new first day: the Journeys move with it. */
  readonly start?: LocalDate | null;
  readonly hiringManagerPersonId?: Id | null;
  readonly documentIds?: readonly Id[];
}

export interface HandoverCancelInput {
  readonly offerId: string;
  readonly reason: string;
}

/** Where the hand-over landed, which the offer stores. */
export interface HandoverTarget {
  readonly caseId: Id;
  readonly relationshipId: Id;
}

/** The seam recruiting calls (ADR 0075): in the caller's transaction, no network, idempotent on the offer. */
export interface RecruitingHandover {
  start(ctx: CommandContext, input: HandoverStartInput): Promise<HandoverTarget>;
  amend(ctx: CommandContext, input: HandoverAmendInput): Promise<HandoverTarget>;
  cancel(ctx: CommandContext, input: HandoverCancelInput): Promise<HandoverTarget>;
}
