import type { OperationContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { issueFacts } from './issues';

export const equipmentHoldingsSource = {
  kind: 'safety.ppe_issue', owner: 'safety', dataClass: 'employment' as const,
  async find(ctx: OperationContext, input: { relationshipId: Id; date: string }) {
    return (await issueFacts(ctx, input.relationshipId, LocalDate.parse(input.date))).filter(({ row, returned }) => row.snapshot.durable && !returned).map(({ row }) => ({
      kind: 'safety.ppe_issue', ref: row.id, label: `${row.snapshot.manufacturer} ${row.snapshot.model}`, command: 'safety.recordReturn', proposedAction: 'return' as const, due: null,
    }));
  },
};

export const collectEquipmentAction = {
  key: 'safety.collect_equipment', owner: 'safety', statutory: false, params: {},
  async start(ctx: OperationContext, input: { relationshipId: Id; referenceDate?: LocalDate | null }) {
    const date = input.referenceDate ?? LocalDate.parse(ctx.clock.now().slice(0, 10));
    return `${input.relationshipId}/${date}`;
  },
  async status(ctx: OperationContext, ref: string) {
    const [relationship, date] = ref.split('/');
    const on = LocalDate.parse(ctx.clock.now().slice(0, 10));
    if (!relationship) return 'blocked' as const;
    const holdings = await equipmentHoldingsSource.find(ctx, { relationshipId: Id.parse(relationship), date: date && date > on ? date : on });
    return holdings.length ? 'open' as const : 'done' as const;
  },
  async reverse() { return 'nothing_to_reverse' as const; },
};
