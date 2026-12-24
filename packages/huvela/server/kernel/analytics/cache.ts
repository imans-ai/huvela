/**
 * The result cache: an evaluation is kept under its query, the viewer's Access Signature and the
 * data version of every source it read, in this process. A write that raises a source's version, or
 * a change of what the viewer may see, makes the key different; nothing is ever invalidated by
 * hand. The cache holds at most `CACHE_SIZE` results and drops the least recently used. What it
 * keeps is already disclosed for that signature.
 */
const CACHE_SIZE = 500;

const entries = new Map<string, unknown>();

/** The key of an evaluation: what was asked, of whom, over which data. */
export function cacheKey(parts: {
  readonly organizationId: string;
  readonly signature: string;
  readonly query: unknown;
  readonly versions: Readonly<Record<string, number>>;
}): string {
  return JSON.stringify([parts.organizationId, parts.signature, parts.query, Object.entries(parts.versions).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))]);
}

export function cached<T>(key: string): T | null {
  if (!entries.has(key)) return null;
  const value = entries.get(key) as T;
  entries.delete(key);
  entries.set(key, value);
  return value;
}

export function remember<T>(key: string, value: T): T {
  entries.delete(key);
  entries.set(key, value);
  while (entries.size > CACHE_SIZE) {
    const oldest = entries.keys().next();
    if (oldest.done) break;
    entries.delete(oldest.value);
  }
  return value;
}
