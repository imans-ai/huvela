/**
 * Operation group `programmes`'s part of the `safety` area's demo: `null`, or `{ seed(ctx, story)
 * }` adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { asPersona, type DemoSeed } from '../../../demo';
import { LocalDate } from '../../../kernel/time';
import { closeStatisticsPeriod, saveDuty } from './index';
import { writeSafetyMetric } from './metric';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(loader, story) {
    const plant = story.establishments.find(row => row.key === 'establishment:manaus');
    if (!plant) return;
    const ctx = await asPersona(loader, { story, persona: 'administrator', permissions: ['huvela.safety.documents_manage'] }, async actor => actor);
    if (!ctx) return;
    const month = LocalDate.startOfMonth(LocalDate.addMonths(story.anchor, -1));
    await closeStatisticsPeriod(ctx, { establishmentId: plant.id, month, enteredHours: { hours: 3600, basis: 'Registro mensal fictício da fábrica' } });
    await writeSafetyMetric(loader, { multiplier: 1000000, consequences: ['lost_time', 'permanent', 'fatal'], commuting: false, thirdParties: false, deaths: true,
      reason: 'Definição fictícia de indicadores de segurança da fábrica' });
    const from = LocalDate.addMonths(story.anchor, -3);
    const to = LocalDate.addDays(LocalDate.addYears(from, 1), -1);
    await saveDuty(ctx, { establishmentId: plant.id, code: 'harassment_prevention', from, to, due: to });
    await saveDuty(ctx, { establishmentId: plant.id, code: 'prevention_week', from, to, due: LocalDate.addDays(story.anchor, 30) });
  },
};
