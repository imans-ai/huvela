/**
 * The Journey Actions the `journeys` area expects from the register (ADR 0080), in the shape
 * `registerJourneyAction` of the `journeys` area takes (ADR 0080: `{ key, owner, statutory, params,
 * start, status, reverse }`). The keys are the catalogue's `payroll.*`, so the owner they declare
 * is `payroll` (the registry checks that the key starts with it); the register implements them.
 * They are registered with `journeys` from composition.
 *
 * - `payroll.admission_filing`: the admission's filings (S-2200, S-2300 in Brazil).
 * - `payroll.termination_filing`: the termination's filings (S-2299, S-2399).
 * - `payroll.termination_settlement`: the termination's duties (payment and documents by day ten,
 *   the FGTS deposit). The Individual Run of the termination is the payroll area's; this action
 *   answers for the obligations only.
 *
 * `start` reconciles the relationship's admission and termination as they stand now (idempotent)
 * and returns a reference; `status` reads the obligations the reference names; `reverse` cancels
 * what was not delivered and answers `needs_human` for what was (its exclusion is a person's
 * decision).
 */
import { and, eq } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { cancelOpen, reconcileFacts } from './opening';
import { PEOPLE_PRODUCER, relationshipFacts } from './people-producer';
import { obligationsObligation } from './schema';

export type JourneyActionStatus = 'open' | 'done' | 'blocked' | 'cancelled';
export type JourneyActionReversal = 'reversed' | 'needs_human' | 'nothing_to_reverse';

/** The shape the `journeys` area registers (ADR 0080), written here so the register does not depend on that area. */
export interface JourneyActionDefinition {
  readonly key: string;
  readonly owner: string;
  readonly statutory: boolean;
  readonly params: Readonly<Record<string, 'text' | 'date' | 'boolean' | 'number'>>;
  start(ctx: CommandContext, input: { readonly journeyId: Id; readonly itemKey: string; readonly relationshipId: Id; readonly params: Readonly<Record<string, unknown>>; readonly referenceDate?: LocalDate | null }): Promise<string>;
  status(ctx: OperationContext, ref: string): Promise<JourneyActionStatus>;
  reverse(ctx: CommandContext, ref: string, reason: string): Promise<JourneyActionReversal>;
}

type Fact = 'admission' | 'termination';
type Kind = 'filing' | 'duty';

const REF = /^(admission|termination):(filing|duty):(.+)$/;

function parseRef(ref: string): { fact: Fact; kind: Kind; relationshipId: Id } | null {
  const match = REF.exec(ref);
  if (!match?.[1] || !match[2] || !match[3]) return null;
  const relationshipId = Id.schema.safeParse(match[3]);
  return relationshipId.success ? { fact: match[1] as Fact, kind: match[2] as Kind, relationshipId: relationshipId.data } : null;
}

async function obligationsOf(ctx: OperationContext, ref: string) {
  const parsed = parseRef(ref);
  if (!parsed) return [];
  return ctx.tx.select().from(obligationsObligation)
    .where(and(
      eq(obligationsObligation.organizationId, ctx.organization.id),
      eq(obligationsObligation.producer, PEOPLE_PRODUCER),
      eq(obligationsObligation.factReference, `${parsed.fact}:${parsed.relationshipId}`),
      eq(obligationsObligation.kind, parsed.kind),
    ));
}

function actionOf(key: string, fact: Fact, kind: Kind): JourneyActionDefinition {
  return {
    key,
    owner: 'payroll',
    statutory: true,
    params: {},
    async start(ctx, input) {
      const employment = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
      if (employment) await reconcileFacts(ctx, { producer: PEOPLE_PRODUCER, reports: await relationshipFacts(ctx, { personId: employment.personId, relationshipId: input.relationshipId }) });
      return `${fact}:${kind}:${input.relationshipId}`;
    },
    async status(ctx, ref) {
      const rows = await obligationsOf(ctx, ref);
      if (rows.length === 0) return fact === 'termination' ? 'open' : 'done';
      const live = rows.filter(row => row.state !== 'cancelled');
      if (live.length === 0) return 'cancelled';
      if (live.some(row => row.state === 'returned' || row.decisionNeeded)) return 'blocked';
      return live.every(row => row.state === 'fulfilled' || row.state === 'not_applicable' || row.state === 'waived') ? 'done' : 'open';
    },
    async reverse(ctx, ref, reason) {
      const rows = (await obligationsOf(ctx, ref)).filter(row => row.state === 'open' || row.state === 'returned' || row.state === 'delivered' || row.state === 'fulfilled');
      if (rows.length === 0) return 'nothing_to_reverse';
      let needsHuman = false;
      for (const row of rows) {
        if (row.state === 'delivered' || row.state === 'fulfilled') {
          needsHuman = true;
          continue;
        }
        await cancelOpen(ctx, row, reason);
      }
      return needsHuman ? 'needs_human' : 'reversed';
    },
  };
}

export const admissionFilingAction = actionOf('payroll.admission_filing', 'admission', 'filing');
export const terminationFilingAction = actionOf('payroll.termination_filing', 'termination', 'filing');
export const terminationSettlementAction = actionOf('payroll.termination_settlement', 'termination', 'duty');

export const JOURNEY_ACTIONS = [admissionFilingAction, terminationFilingAction, terminationSettlementAction] as const;
