/**
 * Proficiency Scales, pure: the shape a published scale version must have, and which versions of a
 * family are comparable. A trend is drawn only inside one family across an unbroken chain of
 * versions each declared `comparableWithPrevious`; otherwise results sit side by side.
 */
import type { Id } from '../../../kernel/ids';

export const MIN_LEVELS = 2;
export const MAX_LEVELS = 7;

export interface ScaleLevelInput {
  readonly level: number;
  readonly name: Readonly<Record<string, string>>;
  readonly anchor: Readonly<Record<string, string>>;
}

export type ScaleIssue
  = | { readonly issue: 'level_count'; readonly index: null }
    | { readonly issue: 'level_order'; readonly index: number }
    | { readonly issue: 'level_name_required'; readonly index: number }
    | { readonly issue: 'level_anchor_required'; readonly index: number };

const hasText = (text: Readonly<Record<string, string>>) => Object.values(text).some(value => value.trim() !== '');

/** The first problem of a scale's levels: two to seven, numbered 1 to n in order, each named and anchored. */
export function scaleIssue(levels: readonly ScaleLevelInput[]): ScaleIssue | null {
  if (levels.length < MIN_LEVELS || levels.length > MAX_LEVELS) return { issue: 'level_count', index: null };
  for (const [index, level] of levels.entries()) {
    if (level.level !== index + 1) return { issue: 'level_order', index };
    if (!hasText(level.name)) return { issue: 'level_name_required', index };
    if (!hasText(level.anchor)) return { issue: 'level_anchor_required', index };
  }
  return null;
}

export interface ScaleVersionLink {
  readonly id: Id;
  readonly family: string;
  readonly number: number;
  readonly comparableWithPrevious: boolean;
}

/**
 * The versions comparable with `versionId`: the run of its family's versions around it that are
 * joined by `comparableWithPrevious`. Always contains the version itself; empty when it is unknown.
 */
export function comparableVersions(versions: readonly ScaleVersionLink[], versionId: Id): Id[] {
  const target = versions.find(version => version.id === versionId);
  if (!target) return [];
  const family = versions.filter(version => version.family === target.family).sort((a, b) => a.number - b.number);
  const at = family.findIndex(version => version.id === versionId);
  let first = at;
  while (first > 0 && family[first]!.comparableWithPrevious) first -= 1;
  let last = at;
  while (last + 1 < family.length && family[last + 1]!.comparableWithPrevious) last += 1;
  return family.slice(first, last + 1).map(version => version.id);
}

/** Whether two scale versions may be compared (the same version, or one comparable run). */
export function areComparable(versions: readonly ScaleVersionLink[], a: Id, b: Id): boolean {
  return a === b || comparableVersions(versions, a).includes(b);
}
