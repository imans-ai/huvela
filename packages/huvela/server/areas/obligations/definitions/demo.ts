/**
 * Operation group `definitions`' part of the `obligations` area's demo: Grupo Taruvel's own
 * Obligation Definitions, stored through the write `saveDefinition` makes after its Permission
 * check (the demo load holds no Permission). The text is what a customer would type: Brazilian
 * Portuguese for the Brazilian entities, European Portuguese for Lisbon. The fictional accounting
 * office is "Contábil Aroeira".
 *
 * - Sending the payroll inputs to the accounting office, three business days before the end of
 *   each month, with the spreadsheet as evidence (Taruvel Indústria and Taruvel Logística).
 * - Sending the holiday map to the Lisbon accounting office at the end of each month.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { LocalDate } from '../../../kernel/time';
import { storeDefinition } from './definitions';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const since = LocalDate.addMonths(LocalDate.startOfMonth(story.anchor), -6);
    await storeDefinition(ctx, {
      code: 'insumos_contabilidade',
      name: 'Envio dos insumos da folha à contabilidade',
      counterparty: 'Contábil Aroeira',
      legalEntityIds: [story.legalEntity('legal-entity:taruvel-industria').id, story.legalEntity('legal-entity:taruvel-logistica').id],
      trigger: 'monthly',
      anchor: 'period_end',
      rule: { kind: 'relative', amount: 3, unit: 'business_days', direction: 'before', dayKind: 'labour', shift: 'none' },
      leadDays: 3,
      completion: 'document',
      legalReference: 'Contrato de prestação de serviços contábeis',
      activeFrom: since,
    });
    await storeDefinition(ctx, {
      code: 'mapa_ferias_lisboa',
      name: 'Envio do mapa de férias ao gabinete de contabilidade',
      counterparty: 'Gabinete de contabilidade',
      legalEntityIds: [story.legalEntity('legal-entity:taruvel-europa').id],
      trigger: 'monthly',
      anchor: 'period_end',
      rule: { kind: 'relative', amount: 0, unit: 'calendar_days', direction: 'after', dayKind: 'labour', shift: 'none' },
      leadDays: 5,
      completion: 'none',
      activeFrom: since,
    });
  },
};
