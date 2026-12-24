import { and, eq, lte } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { refuse } from '../shared';
import { lastChange } from './enrolments';
import { benefitsEnrolment as e } from './schema';

/** These actions track work done in Benefits; starting or reversing a checklist never writes enrolment. */
function action(kind: 'enrol' | 'end') {
  return {
    key: `benefits.${kind}`, owner: 'benefits', statutory: false, params: {},
    async start(_ctx: CommandContext, input: { relationshipId: Id; referenceDate?: LocalDate | null }) {
      if (!input.referenceDate) throw refuse('invalid_input', 'journey_reference_date_required');
      return `${input.relationshipId}:${input.referenceDate}`;
    },
    async status(ctx: OperationContext, ref: string): Promise<'blocked' | 'done' | 'open'> {
      const [id, date] = ref.split(':');
      const relationship = Id.schema.safeParse(id);
      const reference = LocalDate.schema.safeParse(date);
      if (!relationship.success || !reference.success) return 'blocked';
      const rows = await ctx.tx.select({ id: e.id }).from(e)
        .where(and(eq(e.organizationId, ctx.organization.id), eq(e.relationshipId, relationship.data), eq(e.requestState, 'approved'), lte(e.from, reference.data)));
      const changes = await Promise.all(rows.map(row => lastChange(ctx, row.id, reference.data)));
      if (kind === 'enrol') return changes.some(change => !change || change.participation === 'active') ? 'done' : 'open';
      return changes.every(change => change?.participation === 'ended') ? 'done' : 'open';
    },
    async reverse(): Promise<'nothing_to_reverse'> {
      return 'nothing_to_reverse';
    },
  };
}

export const benefitJourneyActions = [action('enrol'), action('end')] as const;
