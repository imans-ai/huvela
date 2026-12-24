/**
 * What the pickers of any screen offer (the unit, Job and Cost Centre pickers, the allocation
 * editor): the open units as a tree, the Jobs offered and the active Cost Centres on a date, with
 * only the fields a picker shows. Read under `huvela.self.use`, because a Movement form or a
 * manager's request needs them without the Structure pages' Permission; nothing here is about a
 * person.
 */
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { listCostCentres } from './cost-centres';
import { listJobs } from './jobs';
import { structureToday } from './kinds';
import { unitTree } from './units';

export interface OrgChoices {
  readonly on: LocalDate;
  /** Depth first, siblings by name. */
  readonly units: readonly { readonly id: Id; readonly parentId: Id | null; readonly name: string; readonly depth: number; readonly legalEntityId: Id | null }[];
  readonly jobs: readonly { readonly id: Id; readonly code: string; readonly title: string; readonly usableAsFunction: boolean; readonly legalEntityId: Id | null }[];
  readonly costCentres: readonly { readonly id: Id; readonly code: string; readonly name: string; readonly legalEntityId: Id | null }[];
}

/** The open units, offered Jobs and active Cost Centres on a date (today by default); for a Legal Entity, those usable for it. */
export const orgChoices = defineQuery('org.choices', async (ctx, input: { on?: LocalDate | null; legalEntityId?: Id | null }): Promise<OrgChoices> => {
  const on = input.on ?? structureToday(ctx);
  const scope = { on, legalEntityId: input.legalEntityId ?? null };
  const tree = await unitTree(ctx, scope);
  const jobs = await listJobs(ctx, scope);
  const centres = await listCostCentres(ctx, scope);
  return {
    on,
    units: tree.units.map(unit => ({ id: unit.id, parentId: unit.parentId, name: unit.name, depth: unit.depth, legalEntityId: unit.legalEntityId })),
    jobs: jobs.map(job => ({ id: job.id, code: job.code, title: job.title, usableAsFunction: job.usableAsFunction, legalEntityId: job.legalEntityId })),
    costCentres: centres.map(centre => ({ id: centre.id, code: centre.code, name: centre.name, legalEntityId: centre.legalEntityId })),
  };
});
