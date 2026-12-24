/**
 * A Hand-off Package's identity and its changes section, as pure rules: the identity is the hash
 * (taken by `package.ts`) of the schema version, the run and its revision, the frozen Input Set's
 * hash and the hash of the package it supersedes, so the same approval always names the same
 * package and a revision never collides with the one it replaces. The changes are computed per
 * relationship against the lines of the package last dispatched.
 */
import type { Id } from '../../../../kernel/ids';
import { canonicalJson } from '../../runs/domain/lifecycle';

/** A line as the changes section compares it. */
export interface ComparedLine {
  readonly relationshipId: Id;
  readonly elementId: Id;
  readonly quantity: string | null;
  readonly segmentFrom: string | null;
  readonly segmentTo: string | null;
  readonly valueAmount: string | null;
  readonly referenceAmount: string | null;
}

export interface PackageChange {
  readonly relationshipId: Id;
  /** `joined` (in this package, not the last), `left`, `lines_changed`. */
  readonly kind: 'joined' | 'left' | 'lines_changed';
  /** The elements whose lines differ, for `lines_changed`. */
  readonly elements: readonly Id[];
}

/** What a run revision's package identity is the hash of, fixed at approval: canonical JSON. */
export function packageIdentity(input: { schemaVersion: number; runId: Id; revision: number; setHash: string; supersedes: string | null }): string {
  return canonicalJson({ schemaVersion: input.schemaVersion, run: input.runId, revision: input.revision, set: input.setHash, supersedes: input.supersedes });
}

const lineKey = (line: ComparedLine) => canonicalJson([line.elementId, line.quantity, line.segmentFrom, line.segmentTo, line.valueAmount, line.referenceAmount]);

function byRelationship(lines: readonly ComparedLine[]): Map<Id, ComparedLine[]> {
  const out = new Map<Id, ComparedLine[]>();
  for (const line of lines) out.set(line.relationshipId, [...(out.get(line.relationshipId) ?? []), line]);
  return out;
}

/** What changed per relationship between the last dispatched package's lines and these; nothing when there was none. */
export function changesBetween(before: readonly ComparedLine[] | null, after: readonly ComparedLine[]): PackageChange[] {
  if (!before) return [];
  const old = byRelationship(before);
  const current = byRelationship(after);
  const changes: PackageChange[] = [];
  for (const [relationshipId, lines] of current) {
    const previous = old.get(relationshipId);
    if (!previous) {
      changes.push({ relationshipId, kind: 'joined', elements: [] });
      continue;
    }
    const oldKeys = new Set(previous.map(lineKey));
    const newKeys = new Set(lines.map(lineKey));
    const changed = [...new Set([...lines.filter(line => !oldKeys.has(lineKey(line))), ...previous.filter(line => !newKeys.has(lineKey(line)))].map(line => line.elementId))].sort();
    if (changed.length > 0) changes.push({ relationshipId, kind: 'lines_changed', elements: changed });
  }
  for (const relationshipId of old.keys()) if (!current.has(relationshipId)) changes.push({ relationshipId, kind: 'left', elements: [] });
  return changes.sort((a, b) => a.relationshipId.localeCompare(b.relationshipId));
}
