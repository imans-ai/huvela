/**
 * What the previews of a batch and of a Reorganization read to show the consequences of a change of
 * units: the Grants limited to units (when the viewer may see Grants at all), each unit's parent on
 * a date, and the unit each relationship is assigned to. The diff itself is the pure
 * `domain/access-diff.ts`.
 */
import { unitTree } from '../../../org';
import { listGrants } from '../../../../kernel/access';
import { HuvelaError } from '../../../../kernel/errors';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { LocalDate } from '../../../../kernel/time';
import { factGroup } from '../../relationships/core/ports';
import type { GrantScope } from './domain/access-diff';

const ASSIGNMENT = 'assignment';

/**
 * The Grants limited to units, or `null` when the viewer may not see Grants (`huvela.access.view`):
 * the preview then says the access diff is for an administrator to read.
 */
export async function unitGrants(ctx: OperationContext): Promise<GrantScope[] | null> {
  try {
    const grants = await listGrants(ctx, { state: 'current' });
    return grants.filter(grant => grant.unitIds !== null).map(grant => ({
      id: grant.id,
      userName: grant.userName,
      profileLabelKey: grant.profile.labelKey,
      profileName: grant.profile.name,
      legalEntityIds: grant.legalEntityIds,
      unitIds: grant.unitIds,
    }));
  }
  catch (error) {
    if (error instanceof HuvelaError && error.code === 'no_permission') return null;
    throw error;
  }
}

/** The open units on a date with their parents and names. */
export async function unitsOn(ctx: OperationContext, on: LocalDate): Promise<{ parents: Map<Id, Id | null>; names: Map<Id, string> }> {
  const tree = await unitTree(ctx, { on });
  return {
    parents: new Map(tree.units.map(unit => [unit.id, unit.parentId])),
    names: new Map(tree.units.map(unit => [unit.id, unit.name])),
  };
}

/** The unit each relationship is assigned to on a date (`null`: unknown or not assigned). */
export async function assignedUnits(ctx: OperationContext, relationshipIds: readonly Id[], on: LocalDate): Promise<Map<Id, Id | null>> {
  const group = factGroup(ASSIGNMENT);
  const out = new Map<Id, Id | null>();
  if (!group || relationshipIds.length === 0) return out;
  const readings = await group.read(ctx, { relationshipIds, date: on });
  for (const id of relationshipIds) {
    const reading = readings.get(id);
    const value = reading?.state === 'known' ? reading.value as { unitId?: Id | null } : null;
    out.set(id, value?.unitId ?? null);
  }
  return out;
}
