/**
 * The capability catalogue the profile editor picks from: every capability code this module knows,
 * with the module that owns it and what it is of no use without, and the default profiles at their
 * current versions as presets.
 *
 * Known codes: the registered ones (`registerCapability`), the shared ones, the codes that need a
 * Grant naming them, the Permissions of the sensitive Data Classes, and every code a current profile
 * version holds. A capability's label and group are the Manifest's, which the client already holds
 * (a kernel module never reads the Manifest), so the client joins the two; a code with no Manifest
 * entry is shown by its code under its owner's group.
 *
 * Needs: what the owner declared with `needs`, and what the class Permissions say by themselves (a
 * class's read code opens its Data Class; its change code also needs its read code). The editor's
 * coherence warning advises from them; the server still decides every read.
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import type { DataClass } from '../../db/schema/columns';
import { defineQuery } from '../http';
import type { Id } from '../ids';
import { SHARED_CAPABILITIES, capabilityRegistrations } from './capabilities';
import { CLASS_PERMISSIONS, GRANT_ONLY_CAPABILITIES } from './domain/rules';
import { requireView } from './profiles';
import { accessProfile, accessProfileVersion } from './schema';

export interface CatalogueCapability {
  readonly code: string;
  /** The module that registered the code's derived rules (`access` for the shared codes); null when none did. */
  readonly owner: string | null;
  /** The capability that reads what this one changes; null when none is declared or known. */
  readonly readCapability: string | null;
  /** The Data Classes it opens, without which it reaches no field of them. */
  readonly dataClasses: readonly DataClass[];
  /** It works only through a Grant naming it: no derived rule reaches it. */
  readonly grantOnly: boolean;
}

/** A default Access Profile at its current version, offered as a starting point. */
export interface CataloguePreset {
  readonly id: Id;
  readonly key: string;
  readonly labelKey: string;
  readonly version: number;
  readonly capabilities: readonly string[];
  readonly dataClasses: readonly DataClass[];
}

export interface CapabilityCatalogue {
  /** Sorted by code. */
  readonly capabilities: readonly CatalogueCapability[];
  /** In the order of the profile list. */
  readonly presets: readonly CataloguePreset[];
}

interface Needs {
  readCapability: string | null;
  dataClasses: DataClass[];
}

/** What the class Permissions need by themselves. */
function classNeeds(): Map<string, Needs> {
  const out = new Map<string, Needs>();
  const add = (code: string, dataClass: DataClass, readCapability: string | null) => {
    const found = out.get(code) ?? { readCapability: null, dataClasses: [] };
    if (!found.dataClasses.includes(dataClass)) found.dataClasses.push(dataClass);
    found.readCapability ??= readCapability;
    out.set(code, found);
  };
  for (const [dataClass, codes] of Object.entries(CLASS_PERMISSIONS) as [DataClass, { read: string; write: string }][]) {
    add(codes.read, dataClass, null);
    if (codes.write !== codes.read) add(codes.write, dataClass, codes.read);
  }
  return out;
}

/** The catalogue of capabilities and the presets. Reading it needs `huvela.access.view` (or `.manage`). */
export const capabilityCatalogue = defineQuery('access.capabilityCatalogue', async (ctx, _input: Record<string, never>): Promise<CapabilityCatalogue> => {
  requireView(ctx);
  const profiles = await ctx.tx.select({
    id: accessProfile.id,
    key: accessProfile.key,
    labelKey: accessProfile.labelKey,
    retiredAt: accessProfile.retiredAt,
    version: accessProfile.version,
    capabilities: accessProfileVersion.capabilities,
    dataClasses: accessProfileVersion.dataClasses,
  }).from(accessProfile)
    .innerJoin(accessProfileVersion, and(
      eq(accessProfileVersion.organizationId, accessProfile.organizationId),
      eq(accessProfileVersion.profileId, accessProfile.id),
      eq(accessProfileVersion.number, accessProfile.version),
    ))
    .where(eq(accessProfile.organizationId, ctx.organization.id))
    .orderBy(asc(sql`${accessProfile.labelKey} is null`), asc(accessProfile.createdAt), asc(accessProfile.id));

  const registrations = new Map(capabilityRegistrations().map(item => [item.code, item]));
  const fromClasses = classNeeds();
  const codes = new Set<string>([
    ...registrations.keys(),
    ...Object.keys(SHARED_CAPABILITIES),
    ...GRANT_ONLY_CAPABILITIES,
    ...fromClasses.keys(),
    ...profiles.flatMap(profile => profile.capabilities),
  ]);
  const capabilities = [...codes].sort().map((code): CatalogueCapability => {
    const registration = registrations.get(code);
    const known = fromClasses.get(code);
    const declared = registration?.needs;
    const dataClasses = [...new Set([...(declared?.dataClasses ?? []), ...(known?.dataClasses ?? [])])];
    return {
      code,
      owner: registration?.owner ?? null,
      readCapability: declared?.read ?? known?.readCapability ?? null,
      dataClasses,
      grantOnly: (GRANT_ONLY_CAPABILITIES as readonly string[]).includes(code),
    };
  });
  const presets = profiles.flatMap((profile): CataloguePreset[] => (profile.labelKey === null || profile.retiredAt !== null
    ? []
    : [{
        id: profile.id,
        key: profile.key,
        labelKey: profile.labelKey,
        version: profile.version,
        capabilities: profile.capabilities,
        dataClasses: profile.dataClasses,
      }]));
  return { capabilities, presets };
});
