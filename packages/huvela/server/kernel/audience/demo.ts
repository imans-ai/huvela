/**
 * The `audience` kernel module's facts in the shared demo story, through its entry point: two Named
 * Audiences the intranet, surveys and Policy Documents of later waves address people with. "Fábrica
 * Manaus" is everyone working at the Manaus Establishment, the agency's external workers included;
 * "Gestores de pessoas" is everyone who heads a unit or has reports. Read by
 * `server/demo/seeds.ts`; never in the production bundle.
 */
import type { DemoSeed } from '../../demo';
import { saveNamedAudience } from '.';

export const demo: DemoSeed = {
  dependsOn: ['structure'],
  async seed(ctx, story) {
    const manaus = story.establishment('establishment:manaus');
    await saveNamedAudience(ctx, { name: 'Fábrica Manaus', definition: { groups: [[{ kind: 'establishment', values: [manaus.id] }]] } });
    await saveNamedAudience(ctx, { name: 'Gestores de pessoas', definition: { groups: [[{ kind: 'manages_people' }]] } });
  },
};
