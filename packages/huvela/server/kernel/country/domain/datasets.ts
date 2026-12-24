/**
 * Statutory Datasets (ADR 0005): typed, append-only, effective-dated files shipped in a Country
 * Pack. Each version carries its validity (`validFrom`, `validTo`), when it was published, until
 * when the release knows it to be current (`coverageUntil`), its sources and the hash of its
 * content. A version is selected by the date of the fact, never by the server date.
 */
import { LocalDate } from '../../time';
import { type JsonValue, canonicalJson, sha256Hex } from './hash';

/** Where a version's content comes from: the official act or publication, cited. */
export interface DatasetSource {
  readonly title: string;
  readonly url?: string;
}

/** One version as a dataset file writes it (dates as `YYYY-MM-DD`). */
export interface DatasetVersionDefinition<T extends JsonValue = JsonValue> {
  /** Unique within the dataset, such as `2026.1`. */
  readonly version: string;
  readonly validFrom: string;
  /** `null` while no later act has ended it. */
  readonly validTo: string | null;
  readonly publishedAt: string;
  /** The last fact date this release vouches for; past it a statutory calculation stops. */
  readonly coverageUntil: string;
  readonly sources: readonly DatasetSource[];
  /**
   * Copy key saying what the version leaves out, when the pack could not ship the whole official
   * table (a subset confirmed from the official source); the Country packs page shows the version
   * as incomplete with this note. Left out when the table is complete.
   */
  readonly incomplete?: string;
  /** `sha256:<hex>` of the canonical JSON of `content`. */
  readonly hash: string;
  readonly content: T;
}

export interface DatasetDefinition<T extends JsonValue = JsonValue> {
  /** `<module>.<name>`, the same key in every pack (`calendar.holidays`). */
  readonly key: string;
  readonly versions: readonly DatasetVersionDefinition<T>[];
}

/** A version once checked: dates parsed, hash verified. */
export interface DatasetVersion<T extends JsonValue = JsonValue> {
  readonly version: string;
  readonly validFrom: LocalDate;
  readonly validTo: LocalDate | null;
  readonly publishedAt: LocalDate;
  readonly coverageUntil: LocalDate;
  readonly sources: readonly DatasetSource[];
  /** Copy key of what the version leaves out, or `null` when it is the whole table. */
  readonly incomplete: string | null;
  readonly hash: string;
  readonly content: T;
}

export interface CheckedDataset<T extends JsonValue = JsonValue> {
  readonly key: string;
  readonly versions: readonly DatasetVersion<T>[];
  /** The latest `coverageUntil` of any version: the dataset's coverage. */
  readonly coverageUntil: LocalDate;
}

export type VersionSelection<T extends JsonValue = JsonValue>
  = | { readonly status: 'found'; readonly version: DatasetVersion<T> }
    | { readonly status: 'stale_dataset'; readonly coverageUntil: LocalDate }
    | { readonly status: 'unsupported'; readonly reason: 'before_first_version' | 'not_in_force' };

const DATASET_KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/;
const HASH = /^sha256:[0-9a-f]{64}$/;

/** The hash a version's file must carry for this content. */
export function contentHash(content: unknown): string {
  return `sha256:${sha256Hex(canonicalJson(content))}`;
}

const inForce = (version: DatasetVersion, on: LocalDate) =>
  version.validFrom <= on && (version.validTo === null || on <= version.validTo);

const overlap = (a: DatasetVersion, b: DatasetVersion) =>
  (b.validTo === null || a.validFrom <= b.validTo) && (a.validTo === null || b.validFrom <= a.validTo);

/**
 * Checks a dataset file and parses it. Throws, naming the dataset and the version, when a date is
 * impossible, a version is repeated, two versions over the same dates were published together, or
 * the content does not match its hash (a tampered or hand-edited file: the message gives the hash
 * the content has, for an author who changed it on purpose and must publish a new version).
 */
export function checkDataset<T extends JsonValue>(definition: DatasetDefinition<T>): CheckedDataset<T> {
  const { key } = definition;
  if (!DATASET_KEY.test(key)) throw new Error(`A Statutory Dataset key is <module>.<name>, such as calendar.holidays, not "${key}"`);
  if (definition.versions.length === 0) throw new Error(`Statutory Dataset ${key} has no version`);
  const seen = new Set<string>();
  const versions = definition.versions.map((entry): DatasetVersion<T> => {
    const where = `Statutory Dataset ${key} version ${entry.version}`;
    if (seen.has(entry.version)) throw new Error(`${where} is declared twice`);
    seen.add(entry.version);
    const version: DatasetVersion<T> = {
      version: entry.version,
      validFrom: LocalDate.parse(entry.validFrom),
      validTo: entry.validTo === null ? null : LocalDate.parse(entry.validTo),
      publishedAt: LocalDate.parse(entry.publishedAt),
      coverageUntil: LocalDate.parse(entry.coverageUntil),
      sources: entry.sources,
      incomplete: entry.incomplete ?? null,
      hash: entry.hash,
      content: entry.content,
    };
    if (version.validTo !== null && version.validTo < version.validFrom) throw new Error(`${where}: validTo is before validFrom`);
    if (version.coverageUntil < version.validFrom) throw new Error(`${where}: coverageUntil is before validFrom`);
    if (version.sources.length === 0) throw new Error(`${where} cites no source`);
    if (!HASH.test(version.hash)) throw new Error(`${where}: the hash must be sha256:<64 hex digits>`);
    const actual = contentHash(version.content);
    if (actual !== version.hash) {
      throw new Error(`${where} fails its hash: the file says ${version.hash}, its content hashes to ${actual}. A published version is never edited; add a new version.`);
    }
    return version;
  });
  versions.forEach((version, index) => {
    for (const other of versions.slice(index + 1)) {
      if (overlap(version, other) && version.publishedAt === other.publishedAt) {
        throw new Error(`Statutory Dataset ${key}: versions ${version.version} and ${other.version} cover the same dates and were published on the same day`);
      }
    }
  });
  const coverageUntil = versions.map(version => version.coverageUntil).reduce(LocalDate.max);
  return { key, versions, coverageUntil };
}

/**
 * The version in force on the fact date. Past the dataset's coverage it answers `stale_dataset`
 * with the coverage date, even when the last version is still open: the release cannot know
 * whether a later act changed the table. When a correction covers the same dates, the later
 * publication wins.
 */
export function selectVersion<T extends JsonValue>(dataset: CheckedDataset<T>, on: LocalDate): VersionSelection<T> {
  if (on > dataset.coverageUntil) return { status: 'stale_dataset', coverageUntil: dataset.coverageUntil };
  const candidates = dataset.versions.filter(version => inForce(version, on));
  if (candidates.length === 0) {
    const first = dataset.versions.map(version => version.validFrom).reduce(LocalDate.min);
    return { status: 'unsupported', reason: on < first ? 'before_first_version' : 'not_in_force' };
  }
  const version = candidates.reduce((winner, candidate) => (candidate.publishedAt > winner.publishedAt ? candidate : winner));
  return { status: 'found', version };
}
