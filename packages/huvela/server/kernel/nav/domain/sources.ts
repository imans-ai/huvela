/**
 * The pure rules of the two registries `nav` keeps besides Home cards: what a source's answer must
 * look like, how search results are capped per group and how the "For you now" items of every
 * source are merged into one short list.
 */

/** A registry key: `<module folder>.<snake_case>`. */
const SOURCE_KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
/** A hit's or item's kind: snake_case, chosen by its source. */
const KIND = /^[a-z][a-z0-9_]*$/;
/** Links stay inside Huvela: a path under `/huvela`, never another origin. */
const HREF = /^\/huvela(?:[/?#]|$)/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function checkSourceKey(registry: string, key: string): void {
  if (!SOURCE_KEY.test(key)) throw new Error(`${registry} key ${key} must be <module>.<snake_case>, such as services.articles`);
}

/** Why a source's answer is refused, or `null` when it is well formed. */
export function problemOfLink(link: { readonly title: unknown; readonly href: unknown }): string | null {
  if (typeof link.title !== 'string' || link.title.trim() === '') return 'a title is a non-empty string';
  if (typeof link.href !== 'string' || !HREF.test(link.href) || link.href.includes('//')) return `href ${String(link.href)} is not a path under /huvela`;
  return null;
}

export function problemOfKind(kind: unknown): string | null {
  return typeof kind === 'string' && KIND.test(kind) ? null : `kind ${String(kind)} is not snake_case`;
}

export function problemOfDue(due: unknown): string | null {
  return due === undefined || (typeof due === 'string' && DATE.test(due)) ? null : `due ${String(due)} is not a date`;
}

/** The first `cap` of a source's answer, and whether it had more. */
export function capped<T>(answer: readonly T[], cap: number): { readonly shown: readonly T[]; readonly more: boolean } {
  return { shown: answer.slice(0, cap), more: answer.length > cap };
}

/** One source's items, in the source's own order, with the source's place among the sources. */
export interface SourceItems<T extends { readonly due?: string }> {
  readonly position: number;
  readonly items: readonly T[];
}

/**
 * The "For you now" list: at most `perSource` items of each source (in the source's order), then
 * dated items first, earliest due first, then undated ones; ties keep the sources' order. At most
 * `cap` in all.
 */
export function mergeForYou<T extends { readonly due?: string }>(sources: readonly SourceItems<T>[], perSource: number, cap: number): T[] {
  const candidates = sources.flatMap(source => source.items.slice(0, perSource).map((item, index) => ({ item, position: source.position, index })));
  candidates.sort((a, b) => {
    const dueA = a.item.due;
    const dueB = b.item.due;
    if (dueA !== undefined && dueB !== undefined && dueA !== dueB) return dueA < dueB ? -1 : 1;
    if (dueA === undefined && dueB !== undefined) return 1;
    if (dueA !== undefined && dueB === undefined) return -1;
    return a.position - b.position || a.index - b.index;
  });
  return candidates.slice(0, cap).map(candidate => candidate.item);
}
