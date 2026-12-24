import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { punchPolicies, savePunchPolicy } from './policies';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const plant = story.establishment('establishment:manaus');
    const location = story.workLocations.find(item => item.key === 'work-location:manaus-plant');
    if (!location || (await punchPolicies(ctx, {})).items.some(item => item.establishmentId === plant.id)) return;
    await savePunchPolicy(ctx, {
      establishmentId: plant.id, methods: ['web', 'mobile', 'kiosk'], location: 'zone_only', photo: 'off',
      noticeText: 'A localização é comparada com a zona no momento da batida. As coordenadas não são guardadas.',
      zones: [{ name: 'Portaria da fábrica', workLocationId: location.id, latitude: -3.12, longitude: -60.02, radiusMeters: 120 }],
    });
  },
};
