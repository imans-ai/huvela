/**
 * Operation group `handoff`'s part of the `worktime` area's demo: an Export Profile with a few
 * fictional item codes for each Brazilian Legal Entity of the story, saved by the administrator
 * persona. The hand-off revisions themselves come from the closing part's real closing.
 */
import { type DemoStory, asPersona } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { saveExportProfile } from './handoffs';
import { EXPORT_CAPABILITY } from './kinds';
import type { ProfileMapping } from './schema';

const MAPPINGS: readonly ProfileMapping[] = [
  { kind: 'regular', code: 'PT001' },
  { kind: 'overtime', band: 1, dayKind: 'normal', code: 'PT150' },
  { kind: 'overtime', band: 2, dayKind: 'normal', code: 'PT151' },
  { kind: 'overtime', dayKind: 'rest', code: 'PT152' },
  { kind: 'overtime', dayKind: 'holiday', code: 'PT153' },
  { kind: 'night_converted_extra', code: 'PT250' },
  { kind: 'break_suppressed', code: 'PT310' },
  { kind: 'unjustified_absence', code: 'PT910' },
  { kind: 'late_early', code: 'PT920' },
  { kind: 'weekly_rest_lost', code: 'PT930' },
];

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const brazilian = story.legalEntities.filter(entity => entity.key !== 'legal-entity:taruvel-europa');
    await asPersona(ctx, { story, persona: 'administrator', permissions: [EXPORT_CAPABILITY] }, async (as) => {
      for (const entity of brazilian) {
        await saveExportProfile(as, { legalEntityId: entity.id, name: 'Folha externa: rubricas de ponto', mappings: MAPPINGS });
      }
    });
  },
};
