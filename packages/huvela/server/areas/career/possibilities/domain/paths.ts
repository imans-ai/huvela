export const linkKinds = ['add', 'suppress'] as const;
type Reason = 'next_rank' | 'management' | 'same_rank' | 'curated';

export function composePaths<T extends string>(input: {
  current: T; visible: readonly T[]; lateral: readonly T[];
  typical: readonly { id: T; reason: 'next_rank' | 'management' }[];
  links: readonly { id: T; kind: typeof linkKinds[number]; note: string | null }[];
}) {
  const visible = new Set(input.visible);
  const hidden = new Set(input.links.filter(({ kind }) => kind === 'suppress').map(({ id }) => id));
  const paths = new Map<T, { id: T; reason: Reason; note: string | null }>();
  function add(id: T, reason: Reason, note: string | null = null) {
    if (id !== input.current && visible.has(id) && !paths.has(id)) paths.set(id, { id, reason, note });
  }
  for (const { id, reason } of input.typical) if (!hidden.has(id)) add(id, reason);
  for (const id of input.lateral) if (!hidden.has(id)) add(id, 'same_rank');
  for (const { id, kind, note } of input.links) if (kind === 'add') add(id, 'curated', note);
  return [...paths.values()];
}
