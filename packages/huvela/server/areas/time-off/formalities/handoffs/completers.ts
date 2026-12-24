/**
 * The Formality completers other areas register (ADR 0034), as a contract the owning areas
 * implement. Time off owns the registry (`registerFormalityCompleter`) and the completion
 * (`completeFormalityAuthoritatively`); this file says, for each kind of act, which
 * module owns it, what it hands over as evidence and when, so that payroll, the obligations area
 * and occupational health register from their composition files with no change here.
 *
 * Until an owner exists, or when the act happens outside Huvela (an external payroll, a processor
 * that files), HR completes the Formality locally with evidence, shown as "recorded outside Huvela".
 */
import type { FormalityKind } from '../ports';

export interface CompleterContract {
  /** The kind of act the Formality is. */
  readonly kind: FormalityKind;
  /** The module that owns the act and registers the completer. */
  readonly module: 'payroll' | 'obligations' | 'occupational-health' | 'time-off';
  /** What the owner's side rests on. */
  readonly session: string;
  /** What the owner passes as `evidenceReference`. */
  readonly evidence: string;
  /** When the owner completes it. */
  readonly when: string;
}

export const COMPLETER_CONTRACTS: readonly CompleterContract[] = [
  {
    kind: 'payment',
    module: 'payroll',
    session: 'the Individual Run for vacation; pay-by two days before the start',
    evidence: 'the Individual Run revision and its payment fact',
    when: 'when the run that pays the vacation reaches its payment fact (level 2: result accepted)',
  },
  {
    kind: 'document',
    module: 'payroll',
    session: 'the vacation receipt is a Pay Statement of the Individual Run',
    evidence: 'the issued statement Document id',
    when: 'when the receipt is issued; the vacation notice itself is time off\'s own completer',
  },
  {
    kind: 'filing',
    module: 'obligations',
    session: 'S-2230 from `timeOff.reportableLeaves`; Fact Notices; Filing Revisions',
    evidence: 'the Filing Revision id and, once returned, the receipt; the fingerprint it reported',
    when: 'when the obligation is delivered (evidence level of the register); a later fingerprint change reopens it as `needs_rework` (the Formality sync)',
  },
  {
    kind: 'exam',
    module: 'occupational-health',
    session: 'the return-to-work exam and fitness',
    evidence: 'the exam record id (never its clinical content)',
    when: 'when the exam has a fitness answer; `fitnessForReturn` answers the rest',
  },
  {
    kind: 'acceptance',
    module: 'time-off',
    session: 'the vacation notice\'s acknowledgement, through the documents kernel',
    evidence: 'the Acceptance id',
    when: 'when the worker acknowledges, or HR stores a signed paper version',
  },
] as const;

/** The module that owns a kind of act, or `null` when HR always records it (a decision, a communication). */
export function ownerOf(kind: FormalityKind): CompleterContract['module'] | null {
  return COMPLETER_CONTRACTS.find(contract => contract.kind === kind)?.module ?? null;
}
