/**
 * Operation group `bank`'s part of the `worktime` area's demo: the Curitiba warehouse's plan (an
 * individual written agreement of six months; the story's same-period policy would expire every lot
 * with its month, so the demo uses the agreement to show lots and expiry), opening balances with
 * their own dates (one lot expiring in five days, one whose vintages are unknown), a person at the
 * negative floor, and a reservation for a day off.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { LocalDate } from '../../../kernel/time';
import { saveHourBankPlan } from './plans';
import { reserveHourBank } from './reservations';
import { seedDemoBank } from './seed';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const curitiba = story.establishments.find(item => item.key === 'establishment:curitiba');
    if (!curitiba) return;
    const workers = story.relationships.filter(item => item.establishmentId === curitiba.id && item.kind === 'employee' && item.end === null).slice(0, 4);
    if (workers.length === 0) return;
    const legalEntityId = workers[0]!.legalEntityId;
    await saveHourBankPlan(ctx, {
      id: story.id('worktime:bank-plan:curitiba'),
      legalEntityId,
      code: 'armazem_individual',
      name: 'Banco de horas do armazém',
      version: {
        effectiveFrom: LocalDate.addDays(story.anchor, -400),
        modality: 'individual_agreement',
        windowMonths: 6,
        feeds: { overtime_band_1: 'bank', overtime_band_2: 'pay', overtime_rest_day: 'pay', overtime_holiday: 'pay' },
        creditFactor: '1',
        dailyCreditMaxSeconds: 7200,
        balanceMaxSeconds: 40 * 3600,
        negativeMaxSeconds: 4 * 3600,
        negativeAtTermination: 'forgive',
        expiryWarningDays: [30, 7],
      },
    });
    const day = (offset: number) => LocalDate.addDays(story.anchor, offset);
    const items = [
      { relationshipId: workers[0]!.id, lots: [{ earnedOn: day(-178), expiresOn: day(5), seconds: 3 * 3600 }, { earnedOn: day(-40), expiresOn: day(140), seconds: 5400 }] },
      { relationshipId: workers[1]?.id, lots: [{ earnedOn: day(-90), expiresOn: day(90), seconds: 6 * 3600 }] },
      { relationshipId: workers[2]?.id, lots: [{ earnedOn: day(-20), expiresOn: day(160), seconds: 1800 }], debit: { on: day(-10), seconds: 1800 + 4 * 3600 } },
    ].filter((item): item is typeof item & { relationshipId: NonNullable<typeof item.relationshipId> } => item.relationshipId !== undefined);
    await seedDemoBank(ctx, { items });
    if (workers[1]) {
      await reserveHourBank(ctx, { relationshipId: workers[1].id, interval: { from: day(6), to: day(6) }, seconds: 4 * 3600, sourceRef: `demo:time_off:${story.id('worktime:bank-day-off')}` });
    }
  },
};
