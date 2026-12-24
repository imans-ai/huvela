import { registerSource, type IssuanceSource } from '../../areas/issuance';
import { disputeIssue, ppeCard, ppeDueCountFor, ppeDueFor, ppeIssuanceStatuses, ppeItems, recordIssue } from '../../areas/safety';
import { HuvelaError } from '../../kernel/errors';
import { relationshipFacts } from '../../kernel/people-port';

const equipment = 'huvela.safety.equipment_issue';
const source: IssuanceSource = {
  key: 'safety', owner: 'safety',
  async due(ctx, input) {
    const count = await ppeDueCountFor(ctx, input);
    if (!count || !ctx.can(equipment)) return { lines: [], elsewhere: count };
    const due = await ppeDueFor(ctx, input);
    if (!due.length) return { lines: [], elsewhere: count };
    const [fact] = await relationshipFacts(ctx, { relationshipIds: [input.relationshipId], on: input.asOf });
    if (!fact) return { lines: [], elsewhere: count };
    const { items } = await ppeItems(ctx, { legalEntityId: fact.legalEntityId });
    return { elsewhere: Math.max(0, count - due.length), lines: due.map(r => ({
      key: r.type, kind: 'ppe', label: r.type, reason: r.replacement ? 'replacement' : 'rule', size: r.size, needsGuidance: true,
      options: items.filter(item => item.type === r.type).map(item => ({ id: item.id, label: `${item.details.manufacturer} ${item.details.model}`, sizes: item.details.sizes })),
    })) };
  },
  async commit(ctx, input) {
    const { lines } = await source.due(ctx, input);
    const written = [];
    for (const selection of input.selections) {
      const pick = lines.find(r => r.key === selection.key);
      const item = pick?.options.find(r => r.id === selection.optionId);
      if (!pick || !item) throw new HuvelaError('version_conflict', { message: 'Safety pick list changed' });
      const issue = await recordIssue(ctx, {
        relationshipId: input.relationshipId, itemId: item.id, issuedOn: input.asOf,
        reason: pick.reason === 'replacement' ? 'expiry' : 'first', quantity: selection.quantity,
        size: selection.size ?? pick.size ?? undefined, guidance: selection.guidance ?? '', exceptionReason: selection.exceptionReason,
      });
      written.push({ ownerRef: issue.id, label: item.label, kind: pick.kind, quantity: selection.quantity, size: selection.size ?? pick.size, acceptanceId: issue.requestId });
    }
    return written;
  },
  async holdings(ctx, { relationshipId, asOf }) {
    const card = await ppeCard(ctx, { relationshipId, forSelf: true });
    const statuses = await ppeIssuanceStatuses(ctx, { relationshipId, asOf, ownerRefs: card.map(r => r.id) });
    return card.flatMap(r => r.snapshot && !statuses.some(s => s.ownerRef === r.id && (s.withdrawn || s.disputed))
      ? [{
          ownerRef: r.id, label: `${r.snapshot.manufacturer} ${r.snapshot.model}`, kind: 'ppe', quantity: r.quantity,
          size: r.size, acceptanceId: r.acknowledgement.state === 'pending' ? r.requestId : null,
        }]
      : []);
  },
  pending: (ctx, input) => ppeIssuanceStatuses(ctx, input),
  dispute: (ctx, input) => disputeIssue(ctx, { issueId: input.ownerRef, account: input.account, worker: input.worker }),
};

export function register(): void {
  registerSource(source);
}
