/**
 * Operation group `offer`'s part of the `services` area's demo: the Linked Services of the built
 * areas are code, registered at boot, so the story adds only HR's overlays on them, through the
 * group's own write path: three featured Services (time off with HR's own Portuguese label, the
 * personal data change and my documents), the directory privacy choice hidden by HR, and equipment
 * requests narrowed to the people of Taruvel Indústria.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { LocalDate } from '../../../kernel/time';
import { writeBulletin } from './bulletins';
import { servicesToday } from './kinds';
import { writeOverride } from './overrides';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const industria = story.legalEntity('legal-entity:taruvel-industria');
    await writeOverride(ctx, { key: 'time-off.request', featured: true, order: 0, labels: { 'pt-br': 'Pedir férias, folga ou licença' } });
    await writeOverride(ctx, { key: 'people.personal_data_change', featured: true, order: 0 });
    await writeOverride(ctx, { key: 'documents.my_documents', featured: true, order: 0 });
    await writeOverride(ctx, { key: 'people.directory_privacy', hidden: true });
    await writeOverride(ctx, { key: 'assets.equipment_request', audience: { groups: [[{ kind: 'legal_entity', values: [industria.id] }]] } });
    const today = servicesToday(ctx);
    await writeBulletin(ctx, {
      surface: 'catalog', kind: 'info', from: LocalDate.addDays(today, -7), until: LocalDate.addDays(today, 30),
      texts: { 'pt-br': 'Nesta semana, o atendimento presencial do RH em Manaus começa às 10h.' },
      audience: { groups: [[{ kind: 'establishment', values: [story.establishment('establishment:manaus').id] }]] },
    });
  },
};
