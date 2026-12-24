/**
 * Country Pack fields of a field group (`pack_data`). Pure.
 *
 * Each storage group keeps its pack fields keyed by pack code, each with the version of the pack's
 * schema it was written with. Which pack fields are required comes from the packs of the Person's
 * confirmed and pending relationships: a Person employed in Brazil and Portugal owes both packs'
 * required fields. A schema bump ships an `upgrade`, applied when an older row is read or written
 * again.
 */
import type { PackDataSchema, PersonFieldGroup, RequiredPersonFields } from '../../persons/ports';

/** The pack fields of one row: per pack code, the schema version written and the values. */
export type StoredPackData = Readonly<Record<string, { readonly version: number; readonly data: Readonly<Record<string, unknown>> }>>;

/** What one pack serving the Person declares. */
export interface ServingPack {
  readonly pack: string;
  readonly packData: readonly PackDataSchema[];
  readonly requiredFields: readonly RequiredPersonFields[];
}

/** The pack fields each serving pack requires for a group, keyed by pack; a pack requiring none is left out. */
export function requiredPackFields(group: PersonFieldGroup, packs: readonly ServingPack[]): Record<string, readonly string[]> {
  const byPack = new Map<string, Set<string>>();
  for (const serving of packs) {
    const declared = new Set(serving.packData.find(schema => schema.group === group)?.fields.map(field => field.code) ?? []);
    const fields = byPack.get(serving.pack) ?? new Set<string>();
    for (const rule of serving.requiredFields) {
      if (rule.group !== group) continue;
      for (const field of rule.fields) if (declared.has(field)) fields.add(field);
    }
    byPack.set(serving.pack, fields);
  }
  return Object.fromEntries([...byPack].filter(([, fields]) => fields.size > 0).map(([pack, fields]) => [pack, [...fields]]));
}

const blank = (value: unknown) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

/** The required pack fields a row lacks, as `[pack, field]` pairs. */
export function missingPackFields(stored: StoredPackData, required: Readonly<Record<string, readonly string[]>>): [string, string][] {
  const missing: [string, string][] = [];
  for (const [pack, fields] of Object.entries(required)) {
    const data = stored[pack]?.data ?? {};
    for (const field of fields) if (blank(data[field])) missing.push([pack, field]);
  }
  return missing;
}

/** A row's data for one pack in the shape of the schema's current version (upgraded when older). */
export function upgradePackData(stored: { readonly version: number; readonly data: Readonly<Record<string, unknown>> }, schema: PackDataSchema): { version: number; data: Record<string, unknown> } {
  if (stored.version >= schema.version) return { version: stored.version, data: { ...stored.data } };
  return { version: schema.version, data: schema.upgrade(stored.version, stored.data) };
}
