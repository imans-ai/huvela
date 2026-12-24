/**
 * The `time-off` area's share of the shared demo story: one part per operation group with demo facts,
 * plus the Brazil pack's part, run in the fixed order below. The area's dependencies on other
 * modules' seeds are declared here once, for every part. Read by `server/demo/seeds.ts`.
 */
import type { DemoSeed } from '../../demo';
import { demo as absences } from './absences/demo';
import { demo as entitlements } from './entitlements/demo';
import { demo as requests } from './requests/demo';
import { demo as programming } from './programming/demo';
import { demo as leaves } from './leaves/demo';
import { demo as formalities } from './formalities/demo';
import { demo as packBr } from './pack-br/demo';

/**
 * A filled part: a `DemoSeed` without dependencies, which this file declares once for the area. It
 * adds its group's facts through entry points, with ids derived from story keys.
 */
type DemoPart = Omit<DemoSeed, 'dependsOn'>;

/** The order of the parts, written once. */
const parts: readonly (DemoPart | null)[] = [
  absences,
  entitlements,
  requests,
  programming,
  leaves,
  formalities,
  packBr,
];

const areaSeed: DemoSeed = {
  dependsOn: ['structure', 'rules', 'calendar', 'periods', 'catalog', 'documents', 'approvals', 'access', 'notifications', 'import', 'org', 'people'],
  async seed(ctx, story) {
    for (const part of parts) await part?.seed(ctx, story);
  },
};

/** `null` while no part is filled, so that the runner has nothing of this area to order. */
export const demo: DemoSeed | null = parts.some(part => part !== null) ? areaSeed : null;
