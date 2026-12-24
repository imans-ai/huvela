/**
 * What the country routes answer, as the client reads it (client code never imports server types,
 * ADR 0010), and the pure rules the screens apply to it: capability flags for one country and how
 * a capability's period and level are shown.
 */

export type CapabilityLevel = 'supported' | 'partial' | 'unsupported';

/** One port in one pack (`GET /api/huvela/ui/country/packs` and `/capabilities`). */
export interface CapabilityRow {
  readonly port: string;
  readonly labelKey: string;
  readonly statutory: boolean;
  readonly level: CapabilityLevel;
  readonly notes: readonly string[];
  readonly from: string | null;
  readonly until: string | null;
}

export interface DatasetVersionRow {
  readonly version: string;
  readonly validFrom: string;
  readonly validTo: string | null;
  readonly publishedAt: string;
  readonly coverageUntil: string;
  /** Copy key of what the version leaves out, or `null` when it is the whole official table. */
  readonly incomplete: string | null;
  readonly hash: string;
}

export interface DatasetRow {
  readonly key: string;
  readonly labelKey: string;
  readonly coverageUntil: string;
  readonly status: 'current' | 'stale' | 'not_in_force';
  readonly currentVersion: string | null;
  readonly versions: readonly DatasetVersionRow[];
}

export interface PackRow {
  readonly code: string;
  readonly labelKey: string;
  readonly release: string;
  readonly countries: readonly string[];
  readonly servesOtherCountries: boolean;
  readonly countriesInUse: readonly string[];
  readonly capabilities: readonly CapabilityRow[];
  readonly datasets: readonly DatasetRow[];
}

/** `GET /api/huvela/ui/country/packs`. */
export interface CountryPacksResponse {
  readonly on: string;
  readonly packs: readonly PackRow[];
}

/** `GET /api/huvela/ui/country/capabilities`. */
export interface CountryCapabilitiesResponse {
  readonly on: string;
  readonly country: string;
  readonly pack: { readonly code: string; readonly labelKey: string; readonly release: string };
  readonly capabilities: readonly CapabilityRow[];
}

/** What a screen asks about one country: the pack, and each port's level and notes. */
export interface CapabilityFlags {
  readonly country: string;
  readonly pack: string;
  /** `unsupported` for a port the server did not list. */
  level(port: string): CapabilityLevel;
  notes(port: string): readonly string[];
}

export function capabilityFlags(response: CountryCapabilitiesResponse): CapabilityFlags {
  const byPort = new Map(response.capabilities.map(row => [row.port, row]));
  return {
    country: response.country,
    pack: response.pack.code,
    level: port => byPort.get(port)?.level ?? 'unsupported',
    notes: port => byPort.get(port)?.notes ?? [],
  };
}

/** The copy key (under `huvela.country.page.capabilities`) and parameters of a capability's period. */
export function periodCopy(row: Pick<CapabilityRow, 'from' | 'until'>): { key: 'always' | 'from' | 'until' | 'between'; params: Record<string, string> } {
  if (row.from && row.until) return { key: 'between', params: { from: row.from, until: row.until } };
  if (row.from) return { key: 'from', params: { from: row.from } };
  if (row.until) return { key: 'until', params: { until: row.until } };
  return { key: 'always', params: {} };
}

/** The badge colour of a level: semantic lanes only (DESIGN.md). */
export function levelColor(level: CapabilityLevel): 'success' | 'warning' | 'neutral' {
  return level === 'supported' ? 'success' : level === 'partial' ? 'warning' : 'neutral';
}
