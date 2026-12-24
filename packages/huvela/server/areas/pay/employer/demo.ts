/**
 * Operation group `employer`'s part of the `pay` area's demo: the Employer Pay Settings of Taruvel
 * Indústria and of its Manaus plant, and a Tax Allocation that is the default of each of its
 * Establishments, through the group's own commands (Organization settings: no person is concerned).
 * Every code is a fictional value of the right format, not a classification of a real company.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { LocalDate } from '../../../kernel/time';
import { saveEmployerSettings, saveTaxAllocation } from './employer';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const industria = story.legalEntity('legal-entity:taruvel-industria');
    const from = LocalDate.parse(`${LocalDate.addYears(story.anchor, -1).slice(0, 4)}-01-01`);
    await saveEmployerSettings(ctx, { legalEntityId: industria.id, from, packData: { taxClassification: '99' } });
    const sites = [
      { key: 'establishment:manaus', code: 'MAO-01', name: 'Fábrica Manaus', settings: { cnae: '2930101', fpas: '507', thirdPartyCode: '0079', rat: '3', fap: '1.1500', fapYear: from.slice(0, 4) } },
      { key: 'establishment:sao-paulo', code: 'SP-01', name: 'Escritório São Paulo', settings: { cnae: '7020400', fpas: '515', thirdPartyCode: '0115', rat: '1', fap: '0.9000', fapYear: from.slice(0, 4) } },
    ];
    for (const site of sites) {
      const establishment = story.establishment(site.key);
      if (establishment.legalEntityId !== industria.id) continue;
      await saveEmployerSettings(ctx, { legalEntityId: industria.id, establishmentId: establishment.id, from, packData: site.settings });
      await saveTaxAllocation(ctx, {
        legalEntityId: industria.id,
        code: site.code,
        name: site.name,
        kind: '01',
        establishmentId: establishment.id,
        isDefault: true,
        activeFrom: from,
        packData: { fpas: site.settings.fpas, thirdPartyCode: site.settings.thirdPartyCode },
      });
    }
  },
};
