/**
 * Ports declared by operation group `profile` of the `career` area (pack ports, ports other modules
 * implement, registries). Re-exported by the area's `ports.ts`.
 */
import { definePort } from '../../../kernel/country';

export interface MobilityNotices {
  notices(input: { kind: 'cover' | 'stretch' | 'rotation' | 'job_change'; rankChange: 'higher' | 'same' | 'lower' | 'unknown'; extended: boolean; changesDomicile: boolean }): readonly string[];
}

export const mobilityNoticesPort = definePort<MobilityNotices>({ name: 'career.mobilityNotices', statutory: false, labelKey: 'huvela.career_possibilities.mobility_notices' });
