/**
 * Operation group `base`'s part of the `pay` area's demo. The base pay of every relationship on
 * payroll is written by the hires themselves (the `people` area's demo part carries the `base_pay`
 * facts, and a merit `pay_change` for a few people), and each hire's Legal Entity got its default
 * monthly Pay Schedule on the way. This part names those schedules as an employer would and adds
 * the Lisbon office's planned payment day, through the group's own command.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { paySchedules, savePaySchedule } from './schedules';

/** The name each Legal Entity gives its default schedule, by story key (Portuguese of Brazil; of Portugal in Lisbon). */
const NAMES: Readonly<Record<string, string>> = {
  'legal-entity:taruvel-industria': 'Folha mensal',
  'legal-entity:taruvel-logistica': 'Folha mensal',
  'legal-entity:taruvel-europa': 'Processamento mensal',
};

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    for (const entity of story.legalEntities) {
      const name = NAMES[entity.key];
      if (!name) continue;
      const schedules = await paySchedules(ctx, { legalEntityId: entity.id });
      const current = schedules.find(schedule => schedule.isDefault);
      if (!current) continue;
      const lisbon = entity.currency === 'EUR';
      await savePaySchedule(ctx, {
        id: current.id,
        legalEntityId: entity.id,
        name,
        frequency: current.frequency,
        anchorDate: current.anchorDate,
        paymentRule: lisbon ? 'days_after_period_end' : current.paymentRule,
        paymentOffset: lisbon ? 0 : current.paymentOffset,
        cutOffDays: lisbon ? 7 : current.cutOffDays,
        isDefault: true,
        activeFrom: current.activeFrom,
        activeUntil: null,
      }, { expectedVersion: current.version });
    }
  },
};
