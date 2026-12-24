import type { Id } from '../../../kernel/ids';
import type { Group } from './schema';

export interface Reach { personId: Id; userId: string; line: readonly Id[] }
interface Bucket { unitId: Id | null; members: Reach[] }

/** Each person belongs to one leaf. Roll only small residuals up; at the scope root absorb
 * a large branch if necessary, rather than excluding a small branch or exposing its size. */
export function reportingGroups(reach: readonly Reach[], minimum: number) {
  interface Branch { unitId: Id | null; direct: Reach[]; children: Map<Id, Branch> }
  const root: Branch = { unitId: null, direct: [], children: new Map() };
  for (const member of reach) {
    let branch = root;
    for (const unitId of [...member.line].reverse()) {
      const child: Branch = branch.children.get(unitId) ?? { unitId, direct: [], children: new Map() };
      branch.children.set(unitId, child);
      branch = child;
    }
    branch.direct.push(member);
  }
  function partition(branch: Branch): { groups: Bucket[]; residual: Reach[] } {
    const groups: Bucket[] = [];
    const residual = [...branch.direct];
    for (const [, child] of [...branch.children].sort(([a], [b]) => a.localeCompare(b))) {
      const result = partition(child);
      groups.push(...result.groups);
      residual.push(...result.residual);
    }
    if (residual.length === 0 || residual.length < minimum) return { groups, residual };
    return { groups: [...groups, { unitId: branch.unitId, members: residual }], residual: [] };
  }
  if (reach.length < minimum) return [];
  const { groups, residual } = partition(root);
  if (residual.length > 0) {
    const absorbed = groups.pop();
    groups.push({ unitId: null, members: [...absorbed?.members ?? [], ...residual] });
  }
  return groups.map((group, index) => ({ ...group, id: `group_${index + 1}` }));
}

export function frozenGroup(group: Pick<Group, 'id' | 'unitId'>, names: ReadonlyMap<Id, string>): Group {
  return { ...group, label: group.unitId ? names.get(group.unitId) ?? '' : '' };
}
