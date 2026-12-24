export interface CohortFacts {
  readonly grade: string | null;
  readonly familyLevel: string | null;
  readonly job: string | null;
  readonly occupation: string | null;
}

export function resolveCohorts(rows: readonly CohortFacts[]) {
  const axes = ['grade', 'familyLevel', 'job', 'occupation'] as const;
  const axis = axes.find(key => rows.length > 0 && rows.filter(row => row[key] !== null).length * 5 >= rows.length * 4);
  return { axis: axis ?? null, keys: rows.map(row => axis ? row[axis] ?? 'unmapped' : 'unmapped') };
}
