import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

/** The review is a statutory Journey Item; recording the underlying facts never completes the review by itself. */
export const requirementsCheckAction = {
  key: 'safety.requirements_check', owner: 'safety', statutory: true, params: {},
  async start(_ctx: OperationContext, input: { relationshipId: Id; referenceDate?: LocalDate | null }) {
    return `${input.relationshipId}/${input.referenceDate ?? ''}`;
  },
  async status() { return 'open' as const; },
  async reverse() { return 'nothing_to_reverse' as const; },
};
