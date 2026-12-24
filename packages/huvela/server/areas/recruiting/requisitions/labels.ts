/**
 * The names a requisition or an Opening shows beside the ids it stores: Legal Entities and
 * Establishments from the `structure` kernel, units, Jobs and Cost Centres from `org` on a date, and
 * Persons from the people port (everyday names; a name is directory data every colleague reads).
 * One call per screen read, whatever the number of rows.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { listEstablishments, listLegalEntities } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { resolveStructure } from '../../org';

export interface Labelled {
  readonly id: Id;
  readonly name: string | null;
}

export interface Labels {
  legalEntity(id: Id): Labelled;
  establishment(id: Id | null): Labelled | null;
  unit(id: Id | null): Labelled | null;
  job(id: Id | null): Labelled | null;
  costCentre(id: Id | null): Labelled | null;
  person(id: Id | null): Labelled | null;
}

export interface LabelRequest {
  readonly on: LocalDate;
  readonly unitIds?: readonly (Id | null)[];
  readonly jobIds?: readonly (Id | null)[];
  readonly costCentreIds?: readonly (Id | null)[];
  readonly personIds?: readonly (Id | null)[];
}

const present = (ids: readonly (Id | null)[] | undefined): Id[] => [...new Set((ids ?? []).filter((id): id is Id => id !== null))];

/** The names of everything a list of records refers to. */
export async function labelsFor(ctx: OperationContext, request: LabelRequest): Promise<Labels> {
  const entities = new Map((await listLegalEntities(ctx, { includeInactive: true })).map(entity => [entity.id, entity.displayName]));
  const establishments = new Map((await listEstablishments(ctx, { includeInactive: true })).map(item => [item.id, item.attributes?.name ?? item.registrationFormatted]));
  const structure = await resolveStructure(ctx, { on: request.on, unitIds: present(request.unitIds), jobIds: present(request.jobIds), costCentreIds: present(request.costCentreIds) });
  const personIds = present(request.personIds);
  const names = personIds.length > 0 ? await people(ctx).displayNames(ctx, { personIds, purpose: 'everyday' }) : new Map<Id, string>();
  const of = (id: Id | null, name: (id: Id) => string | null | undefined): Labelled | null => (id === null ? null : { id, name: name(id) ?? null });
  return {
    legalEntity: id => ({ id, name: entities.get(id) ?? null }),
    establishment: id => of(id, key => establishments.get(key)),
    unit: id => of(id, key => structure.units[key]?.label),
    job: id => of(id, key => structure.jobs[key]?.label),
    costCentre: id => of(id, key => structure.costCentres[key]?.label),
    person: id => of(id, key => names.get(key)),
  };
}
