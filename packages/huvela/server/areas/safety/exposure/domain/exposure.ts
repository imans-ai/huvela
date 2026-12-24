export const dimensions = ['establishmentId', 'unitId', 'jobId', 'functionId', 'positionId'] as const;
type Dimension = typeof dimensions[number];
export type Placement<Key extends string> = Partial<Record<Dimension, Key | null>>;

export function proposeGroups<Key extends string>(placement: Placement<Key>, rules: readonly {
  id: Key;
  version: number;
  groupId: Key;
  priority: number;
  criteria: Placement<Key>;
}[]) {
  const seen = new Set<Key>();
  return [...rules].sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id)).flatMap((rule) => {
    if (seen.has(rule.groupId) || !dimensions.every(key => rule.criteria[key] == null || placement[key] === rule.criteria[key])) return [];
    seen.add(rule.groupId);
    return [{ groupId: rule.groupId, ruleId: rule.id, ruleVersion: rule.version }];
  });
}

export function planRevision<Key extends string>(from: Key | null, assignments: readonly { relationshipId: Key; groupVersionId: Key }[], exclusions: readonly Key[], before: readonly string[], after: readonly string[]) {
  const people = [...new Set(assignments.filter(row => row.groupVersionId === from).map(row => row.relationshipId))].sort();
  return {
    affected: people.filter(id => !exclusions.includes(id)),
    excluded: people.filter(id => exclusions.includes(id)),
    added: [...new Set(after)].filter(code => !before.includes(code)).sort(),
    removed: [...new Set(before)].filter(code => !after.includes(code)).sort(),
  };
}
