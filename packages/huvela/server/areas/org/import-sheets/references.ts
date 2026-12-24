/**
 * How an import file names the organisation's records, and the lookup from those names to ids: a
 * unit by its path from the root (`Grupo / Comercial / Vendas`), a Job and a Cost Centre by code,
 * compared without case or surrounding spaces. Used by this group's sheets and, through the area's
 * entry point, by the `people` area's relationships sheet, so both read a path the same way.
 */
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { listCostCentres, listJobs, unitTree } from '../structure';

/** The separator of a unit's path. */
export const PATH_SEPARATOR = '/';

/** A path's segments: trimmed, single spaces, empty ones dropped. */
export function pathSegments(path: string): string[] {
  return path.split(PATH_SEPARATOR).map(part => part.trim().replace(/\s+/g, ' ')).filter(part => part.length > 0);
}

/** The key a path is compared by. */
export const unitPathKey = (path: string | readonly string[]): string =>
  (typeof path === 'string' ? pathSegments(path) : path).map(part => part.toLowerCase()).join(PATH_SEPARATOR);

/** The key a code is compared by. */
export const codeKey = (code: string): string => code.trim().replace(/\s+/g, ' ').toLowerCase();

/** One open unit, as the sheets compare it. */
export interface UnitByPath {
  readonly id: Id;
  readonly name: string;
  readonly typeCode: string;
  readonly defaultCostCentreCode: string | null;
  readonly legalEntityId: Id | null;
  readonly version: number;
}

/** The units open on a date, by path key, from the tree's parent links. */
export async function unitsByPath(ctx: OperationContext, on: LocalDate): Promise<Map<string, UnitByPath>> {
  const tree = await unitTree(ctx, { on });
  const byId = new Map(tree.units.map(unit => [unit.id, unit]));
  const out = new Map<string, UnitByPath>();
  for (const unit of tree.units) {
    const names: string[] = [];
    let current: typeof unit | undefined = unit;
    while (current) {
      names.unshift(current.name);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    out.set(unitPathKey(names), {
      id: unit.id,
      name: unit.name,
      typeCode: unit.typeCode,
      defaultCostCentreCode: unit.defaultCostCentreCode,
      legalEntityId: unit.legalEntityId,
      version: unit.version,
    });
  }
  return out;
}

/** Ids by the keys an import file uses: units open on the date by path, every Job and Cost Centre by code. */
export interface OrgReferences {
  readonly units: Readonly<Record<string, Id>>;
  readonly jobs: Readonly<Record<string, Id>>;
  readonly costCentres: Readonly<Record<string, Id>>;
}

/**
 * The organisation's records by the names an import file gives them, as of a date. A caller looks
 * up `unitPathKey(path)` and `codeKey(code)`; a missing key means the record does not exist (yet).
 */
export const orgReferences = defineQuery('org.importReferences', async (ctx, input: { on: LocalDate }): Promise<OrgReferences> => {
  const units = await unitsByPath(ctx, input.on);
  const jobs = await listJobs(ctx, { on: input.on, includeInactive: true });
  const centres = await listCostCentres(ctx, { on: input.on, includeInactive: true });
  return {
    units: Object.fromEntries([...units].map(([key, unit]) => [key, unit.id])),
    jobs: Object.fromEntries(jobs.map(job => [codeKey(job.code), job.id])),
    costCentres: Object.fromEntries(centres.map(centre => [codeKey(centre.code), centre.id])),
  };
});
