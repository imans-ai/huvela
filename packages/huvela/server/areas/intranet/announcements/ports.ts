/**
 * Ports declared by operation group `announcements` of the `intranet` area. Re-exported by the
 * area's `ports.ts`, which the Country Packs import.
 *
 * - `intranet.conduct` (pack port, not statutory): whether the opened detail of the Follow-up List
 *   may be shown at all (a pack may force it off), and whether confirmation-required announcements
 *   carry a line asking people to read and confirm during their working hours (Brazil: CLT art. 4,
 *   TST Súmula 428). It also carries the advisory terms of the sensitive-text prompt
 *   (`sensitiveTextTerms`); report reasons are fixed in the `moderation` group, not here.
 * - The Acceptance states of a linked Policy Document: read live through the `documents` kernel's
 *   narrow `acceptanceStates`, which a test may stand in for with `registerAcceptanceStates`.
 *   Nothing from it is ever stored.
 */
import { definePort } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

/** What a Country Pack says about following up read confirmations. */
export interface ConductPolicy {
  /** `forced_off`: the "opened, not confirmed" split is never shown for people of this pack's Legal Entities. */
  readonly followUpDetail: 'allowed' | 'forced_off';
  /** Confirmation-required announcements show the working-time line (editable by the Organization later). */
  readonly workingTimeLine: boolean;
  /** Advisory terms only: never a moderation word list. */
  readonly sensitiveTextTerms?: readonly string[];
  /** Where the policy comes from, for the settings screen and the golden cases. */
  readonly source: string;
}

export interface ConductPort {
  policy(on: LocalDate): ConductPolicy;
}

export const conductPort = definePort<ConductPort>({
  name: 'intranet.conduct',
  statutory: false,
  labelKey: 'huvela.intranet.announcements.ports.conduct',
});

/** The Acceptance of a policy's current version, as the Follow-up List may show it. */
export type AcceptanceState = 'accepted' | 'pending' | 'not_required';

/** The reader of Acceptance states the Follow-up List uses. */
export type AcceptanceStatesSource = (ctx: OperationContext, input: { readonly policyId: Id; readonly personIds: readonly Id[] }) => Promise<Readonly<Record<string, AcceptanceState>>>;

let standIn: AcceptanceStatesSource | null = null;

/** Replaces the `documents` kernel's reader, for a contract test; returns the undo. */
export function registerAcceptanceStates(source: AcceptanceStatesSource): () => void {
  standIn = source;
  return () => {
    if (standIn === source) standIn = null;
  };
}

/** The stand-in a test registered, or `null` for the `documents` kernel's own. */
export const acceptanceStatesStandIn = (): AcceptanceStatesSource | null => standIn;
