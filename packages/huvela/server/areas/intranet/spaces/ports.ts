/**
 * Ports declared by operation group `spaces` of the `intranet` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import { definePort } from '../../../kernel/country';

export interface RepresentativeBody {
  readonly kind: string;
  readonly constituency: 'legal_entity' | 'establishment';
  readonly employerMayPost: boolean;
  readonly source: string;
}

export interface RepresentationPort {
  readonly bodies: readonly RepresentativeBody[];
  readonly removalReasons: readonly string[];
}

export const representationPort = definePort<RepresentationPort>({
  name: 'intranet.representation', statutory: false, labelKey: 'huvela.intranet.boards.title',
});
