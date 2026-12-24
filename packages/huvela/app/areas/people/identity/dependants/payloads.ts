/**
 * What the group's forms send, and the response types they read back. No Nuxt, no Vue runtime.
 */
import type { DesignationScope } from './types';

export type { Dependant, Dependants, DesignationResult } from './types';

export interface DependantResultPayload {
  readonly id?: string | null;
  readonly name: string;
  readonly birthDate: string | null;
  readonly relation: string;
  readonly identifier: { readonly scheme: string; readonly issuingCountry: string; readonly value: string } | null;
}

export interface DesignationPayload {
  readonly id?: string | null;
  readonly dependantId: string;
  readonly purpose: string;
  readonly scope: DesignationScope;
  readonly legalEntityId: string | null;
  readonly relationshipId: string | null;
  readonly validFrom: string;
  readonly validTo: string | null;
  readonly data: Readonly<Record<string, string>>;
}
