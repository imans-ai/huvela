/**
 * The response shapes of the Blackout Period routes, as the screens read them (mirroring
 * `server/areas/time-off/programming/blackouts`; client code imports no server code).
 */
import type { AbsenceCategory } from '../../types';

export type BlackoutScope = 'legal_entity' | 'establishment' | 'unit';
export type BlackoutEffect = 'warn' | 'block';

export interface BlackoutView {
  readonly id: string;
  readonly legalEntityId: string;
  readonly scopeKind: BlackoutScope;
  readonly scopeId: string;
  readonly scopeName: string | null;
  readonly name: string;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly effect: BlackoutEffect;
  readonly categories: readonly AbsenceCategory[];
  readonly typeCodes: readonly string[];
  readonly exceptions: readonly { readonly relationshipId: string; readonly personName: string | null }[];
  readonly active: boolean;
  readonly version: number;
}

export interface BlackoutBody {
  readonly id: string | null;
  readonly legalEntityId: string;
  readonly scopeKind: BlackoutScope;
  readonly scopeId: string | null;
  readonly name: string;
  readonly startsOn: string;
  readonly endsOn: string;
  readonly effect: BlackoutEffect;
  readonly categories: readonly AbsenceCategory[];
  readonly typeCodes: readonly string[];
  readonly exceptions: readonly string[];
}
