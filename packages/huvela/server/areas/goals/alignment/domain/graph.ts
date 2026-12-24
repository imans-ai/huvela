export interface Edge<T> { readonly from: T; readonly to: T }

export function reaches<T>(edges: readonly Edge<T>[], from: T, to: T): boolean {
  const pending = [from];
  const seen = new Set<T>();
  for (const node of pending) {
    if (node === to) return true;
    if (seen.has(node)) continue;
    seen.add(node);
    for (const edge of edges) if (edge.from === node) pending.push(edge.to);
  }
  return false;
}

export function adoption(eligible: number, withPlan: number, stale: number, minimum = 5) {
  return eligible < minimum ? null : { eligible, withPlan, stale };
}
