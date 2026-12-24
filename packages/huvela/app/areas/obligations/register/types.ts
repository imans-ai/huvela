/**
 * The pure part of the register's screens: the response shapes of the routes under
 * `/api/huvela/ui/obligations/` (mirrored, never imported from the server), the words of an
 * Obligation (its name, counterparty, urgency and progress), the worklist's query and the form
 * schemas with the same shape as the routes' inputs. No Nuxt or Vue runtime import, so Vitest covers
 * it under `test/client/`.
 */
import { z } from 'zod';

type Translate = (key: string, params?: Record<string, unknown>) => string;

export const OBLIGATION_STATES = ['open', 'delivered', 'fulfilled', 'returned', 'not_applicable', 'waived', 'cancelled'] as const;
export type ObligationState = (typeof OBLIGATION_STATES)[number];

export const URGENCIES = ['upcoming', 'due_soon', 'due_today', 'overdue', 'closed'] as const;
export type Urgency = (typeof URGENCIES)[number];

export const EVIDENCE_LEVELS = ['claimed', 'document', 'receipt'] as const;
export type EvidenceLevel = (typeof EVIDENCE_LEVELS)[number];

export type CompletionEvidence = 'none' | 'document' | 'receipt' | 'payment';
export type Deliverer = 'employer' | 'processor';

/** `GET /api/huvela/ui/obligations`, one row. */
export interface ObligationRow {
  readonly id: string;
  readonly definitionCode: string;
  readonly definitionSource: 'pack' | 'organization';
  readonly labelKey: string | null;
  readonly name: string | null;
  readonly kind: 'duty' | 'filing';
  readonly family: string;
  readonly counterparty: string;
  readonly counterpartyKey: string | null;
  readonly eventType: string | null;
  readonly filingFamily: string | null;
  readonly legalEntityId: string;
  readonly personId: string | null;
  readonly relationshipId: string | null;
  readonly personName: string | null;
  readonly factDate: string | null;
  readonly periodReference: string | null;
  readonly params: Readonly<Record<string, string | number>>;
  readonly dueOn: string;
  readonly leadDays: number;
  readonly urgency: Urgency;
  readonly state: ObligationState;
  readonly deliverer: Deliverer;
  readonly completion: CompletionEvidence;
  readonly waivable: boolean;
  readonly evidence: EvidenceLevel | null;
  readonly deliveredOn: string | null;
  readonly daysLate: number | null;
  readonly decisionNeeded: boolean;
  readonly closedReason: string | null;
  readonly stale: boolean;
  readonly hidden: readonly string[];
  readonly version: number;
}

export interface AttemptView {
  readonly id: string;
  readonly level: EvidenceLevel;
  readonly paymentProof: boolean;
  readonly deliveredOn: string;
  readonly documentId: string | null;
  readonly receipt: string | null;
  readonly note: string | null;
  readonly onBehalfOf: string | null;
  readonly recordedAt: string;
}

export interface DueExplanation {
  readonly anchor: string | null;
  readonly start: string | null;
  readonly skipped: readonly { readonly date: string; readonly reason: string }[];
  readonly legalReference: string | null;
  readonly researchReference: string | null;
  readonly unconfirmed: string | null;
  readonly stale: boolean;
}

/** `GET /api/huvela/ui/obligations/[obligationId]`. */
export interface ObligationDetail extends ObligationRow {
  readonly producer: string;
  readonly dueExplanation: DueExplanation | null;
  readonly attempts: readonly AttemptView[];
}

/** What a command on one Obligation answers. */
export interface ObligationChange {
  readonly id: string;
  readonly state: ObligationState;
  readonly decisionNeeded: boolean;
  readonly version: number;
}

// ---------------------------------------------------------------------------------------------
// The worklist's filters

/** `live`: what still asks for something (open, delivered with evidence missing, returned). */
export type StateFilter = 'live' | 'all' | ObligationState;

export interface WorklistFilters {
  readonly legalEntityId: string | null;
  readonly family: string | null;
  readonly state: StateFilter;
  readonly urgency: Urgency | null;
  readonly kind: 'duty' | 'filing' | null;
}

export const defaultFilters = (): WorklistFilters => ({ legalEntityId: null, family: null, state: 'live', urgency: null, kind: null });

/** The query string of `GET /api/huvela/ui/obligations` for the filters. */
export function worklistQuery(filters: WorklistFilters): Record<string, string | undefined> {
  const states = filters.state === 'live' || filters.state === 'all' ? undefined : filters.state;
  return {
    legalEntityIds: filters.legalEntityId ?? undefined,
    families: filters.family ?? undefined,
    states,
    includeClosed: filters.state === 'all' ? 'true' : undefined,
    urgency: filters.urgency ?? undefined,
    kind: filters.kind ?? undefined,
  };
}

/** How many filters differ from the default, for the toolbar's count. */
export function activeFilters(filters: WorklistFilters): number {
  return [filters.legalEntityId !== null, filters.family !== null, filters.state !== 'live', filters.urgency !== null, filters.kind !== null].filter(Boolean).length;
}

// ---------------------------------------------------------------------------------------------
// Words

type BadgeColor = 'neutral' | 'info' | 'success' | 'warning' | 'error';

export interface Badge {
  readonly key: string;
  readonly color: BadgeColor;
  readonly icon: string;
}

/** The name of an Obligation: the pack's copy, or the Organization's own text. */
export function obligationTitle(row: Pick<ObligationRow, 'labelKey' | 'name' | 'definitionCode'>, t: Translate): string {
  if (row.labelKey) return t(row.labelKey);
  return row.name ?? row.definitionCode;
}

/** Who the Obligation is owed to: the pack's copy, or the Organization's own text. */
export function counterpartyText(row: Pick<ObligationRow, 'counterparty' | 'counterpartyKey'>, t: Translate): string {
  return row.counterpartyKey ? t(row.counterpartyKey) : row.counterparty;
}

/** The urgency badge: the icon is the pattern that carries the meaning beside the colour. */
export function urgencyBadge(urgency: Urgency): Badge {
  switch (urgency) {
    case 'overdue':
      return { key: 'overdue', color: 'error', icon: 'i-lucide-alarm-clock-off' };
    case 'due_today':
      return { key: 'due_today', color: 'warning', icon: 'i-lucide-alarm-clock' };
    case 'due_soon':
      return { key: 'due_soon', color: 'warning', icon: 'i-lucide-clock' };
    case 'upcoming':
      return { key: 'upcoming', color: 'info', icon: 'i-lucide-calendar' };
    case 'closed':
      return { key: 'closed', color: 'neutral', icon: 'i-lucide-circle-check' };
  }
}

/**
 * Where an Obligation stands, with its evidence: "delivered without receipt" (the deliverer's word
 * or a document, when the definition asks for more) is a weaker, warning state, never painted as
 * done; only a fulfilled Obligation is green, and "evidence received" is told from "done".
 */
export function progressBadge(row: Pick<ObligationRow, 'state' | 'evidence' | 'completion' | 'decisionNeeded'>): Badge {
  if (row.decisionNeeded) return { key: 'decision_needed', color: 'warning', icon: 'i-lucide-circle-help' };
  switch (row.state) {
    case 'open':
      return { key: 'open', color: 'neutral', icon: 'i-lucide-circle-dashed' };
    case 'delivered':
      return row.completion === 'receipt'
        ? { key: 'delivered_without_receipt', color: 'warning', icon: 'i-lucide-send' }
        : { key: 'delivered_evidence_missing', color: 'warning', icon: 'i-lucide-send' };
    case 'fulfilled':
      return row.evidence === 'receipt'
        ? { key: 'evidence_received', color: 'success', icon: 'i-lucide-badge-check' }
        : { key: 'fulfilled', color: 'success', icon: 'i-lucide-circle-check' };
    case 'returned':
      return { key: 'returned', color: 'error', icon: 'i-lucide-undo-2' };
    case 'not_applicable':
      return { key: 'not_applicable', color: 'neutral', icon: 'i-lucide-circle-slash' };
    case 'waived':
      return { key: 'waived', color: 'neutral', icon: 'i-lucide-circle-minus' };
    case 'cancelled':
      return { key: 'cancelled', color: 'neutral', icon: 'i-lucide-circle-x' };
  }
}

/** What the Obligation is about: the Person (or that the viewer's rule hides it), the period, or the Legal Entity. */
export function subjectText(row: Pick<ObligationRow, 'personId' | 'personName' | 'periodReference'>, t: Translate): string {
  if (row.personId) return row.personName ?? t('huvela.obligations.register.row.person_hidden');
  if (row.periodReference) return t('huvela.obligations.register.row.period', { period: row.periodReference });
  return t('huvela.obligations.register.row.legal_entity');
}

/** Whether a person may still act on it (a live one), record that it does not apply (nothing delivered) or waive it (the Organization's own). */
export function actionsOf(row: Pick<ObligationRow, 'state' | 'waivable' | 'decisionNeeded'>): { readonly deliver: boolean; readonly notApplicable: boolean; readonly waive: boolean; readonly decide: boolean } {
  const live = row.state === 'open' || row.state === 'delivered' || row.state === 'returned';
  return {
    deliver: live,
    notApplicable: row.state === 'open' || row.state === 'returned',
    waive: live && row.waivable,
    decide: row.decisionNeeded,
  };
}

// ---------------------------------------------------------------------------------------------
// Forms

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The delivery form: the deliverer's word or the counterparty's receipt. A Document as evidence is
 * recorded through the route with its id (the page has no uploader of its own yet).
 */
export const attemptFormSchema = z.object({
  level: z.enum(['claimed', 'receipt']),
  deliveredOn: z.string().regex(DATE, 'huvela.obligations.register.errors.delivered_on'),
  receipt: z.string().trim().max(80),
  onBehalfOf: z.string().trim().max(120),
  note: z.string().trim().max(500),
}).superRefine((value, context) => {
  if (value.level === 'receipt' && value.receipt === '') context.addIssue({ code: 'custom', path: ['receipt'], message: 'huvela.obligations.register.errors.receipt_required' });
});

export interface AttemptFormState {
  level: 'claimed' | 'receipt';
  deliveredOn: string;
  receipt: string;
  onBehalfOf: string;
  note: string;
}

export const attemptFormState = (today: string): AttemptFormState => ({ level: 'claimed', deliveredOn: today, receipt: '', onBehalfOf: '', note: '' });

/** The body of `POST /api/huvela/ui/obligations/[obligationId]/attempts`. */
export function attemptFormInput(state: AttemptFormState) {
  return {
    level: state.level,
    deliveredOn: state.deliveredOn,
    receipt: state.level === 'receipt' ? state.receipt.trim() : null,
    onBehalfOf: state.onBehalfOf.trim() || null,
    note: state.note.trim() || null,
  };
}

/** What a closure form does: record that it does not apply, waive it, or decide on a reversed trigger. */
export type Closure = 'not_applicable' | 'waive' | 'keep' | 'lapse';

export const closureFormSchema = z.object({
  reason: z.string().trim().min(1, 'huvela.obligations.register.errors.reason_required').max(500),
});

export interface ClosureFormState {
  reason: string;
}
