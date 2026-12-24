/**
 * Which Country Pack serves a Legal Entity's document rules. A pack that has not registered
 * `people.requirements` is served by the `generic` implementation; the reads say
 * so (`recordsOnly`) and completeness reports it as a finding instead of hiding it.
 */
import { capability, packFor, portFor } from '../../../../kernel/country';
import type { LocalDate } from '../../../../kernel/time';
import { type PeopleRequirementsPort, peopleRequirementsPort } from './ports';

const GENERIC = 'generic';
let genericRequirements: PeopleRequirementsPort | null = null;

/** Hands the group the `generic` pack's implementation, which serves every pack that has none. Called from composition. */
export function useGenericRequirements(port: PeopleRequirementsPort): void {
  genericRequirements = port;
}

export interface ServingRequirements {
  readonly pack: string;
  readonly port: PeopleRequirementsPort;
  /** The pack has no `people.requirements` of its own: the `generic` rules serve. */
  readonly recordsOnly: boolean;
}

function generic(): PeopleRequirementsPort {
  if (!genericRequirements) throw new TypeError('The generic people.requirements implementation is not registered (server/composition/people/requirements/documents.ts)');
  return genericRequirements;
}

/** The implementation serving a Legal Entity's country on a date. */
export function requirementsPortFor(country: string, on: LocalDate): ServingRequirements {
  const pack = packFor({ country });
  if (capability({ country }, peopleRequirementsPort, on).level === 'unsupported') return { pack: GENERIC, port: generic(), recordsOnly: true };
  return { pack: pack.code, port: portFor({ country }, peopleRequirementsPort, on), recordsOnly: pack.code === GENERIC };
}
