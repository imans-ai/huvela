import { LocalDate, type LocalDate as Day } from '../../../../kernel/time';

export const kinds = ['exam', 'training', 'equipment', 'instruction'] as const;
export type Kind = typeof kinds[number];
export type State = 'required' | 'pending' | 'satisfied' | 'overdue' | 'exempt' | 'unknown' | 'unsupported';
export interface Rule {
  code: string;
  kind: Kind;
  target: string;
  from: Day;
  dueDays: number;
  intervalDays: number | null;
  blocks: string[];
  source: 'pack' | 'technical_document' | 'organization';
}

export function matches(criteria: { hazards?: readonly string[]; activities?: readonly string[] }, facts: { hazards: readonly string[]; activities: readonly string[] }): boolean {
  return (criteria.hazards ?? []).every(code => facts.hazards.includes(code))
    && (criteria.activities ?? []).every(code => facts.activities.includes(code));
}

export function combine(rules: readonly Rule[]) {
  const combined = new Map<string, Rule & { dueOn: Day; codes: string[] }>();
  for (const rule of rules) {
    const key = `${rule.kind}:${rule.target}`;
    const dueOn = LocalDate.addDays(rule.from, rule.dueDays);
    const current = combined.get(key);
    if (!current) {
      combined.set(key, { ...rule, dueOn, codes: [rule.code] });
      continue;
    }
    combined.set(key, {
      ...(rule.source === 'pack' ? rule : current),
      dueOn: dueOn < current.dueOn ? dueOn : current.dueOn,
      intervalDays: current.intervalDays === null ? rule.intervalDays : rule.intervalDays === null ? current.intervalDays : Math.min(current.intervalDays, rule.intervalDays),
      codes: [...current.codes, rule.code],
      blocks: [...new Set([...current.blocks, ...rule.blocks])].sort(),
    });
  }
  return [...combined.values()];
}

export function matrix<T extends { relationshipId: string; kind: Kind | 'restricted' }>(findings: readonly T[]) {
  const rows = new Map<string, Record<Kind | 'restricted', T[]>>();
  for (const finding of findings) {
    const cells = rows.get(finding.relationshipId) ?? { exam: [], training: [], equipment: [], instruction: [], restricted: [] };
    cells[finding.kind].push(finding);
    rows.set(finding.relationshipId, cells);
  }
  return [...rows].map(([relationshipId, cells]) => ({ relationshipId, cells }));
}
