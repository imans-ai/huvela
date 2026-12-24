/**
 * Operation group `custody`'s part of the `occupational-health` area's demo: `null`, or `{
 * seed(ctx, story) }` adding this group's facts through entry points, with ids derived from story
 * keys. The area's `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona } from '../../../demo';
import { PERSONA_USER_PREFIX, createProfile, grantAccess } from '../../../kernel/access';
import { LocalDate } from '../../../kernel/time';
import { CONFIGURE } from '../exams/store';
import { recordCustody } from './records';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(loader, story) {
    const site = story.establishments.find(row => row.key === 'establishment:manaus');
    if (!site) return;
    const ctx = await asPersona(loader, { story, persona: 'administrator', permissions: [CONFIGURE] }, async as => as);
    if (!ctx) return;
    const profile = await createProfile(loader, { name: 'Custódia médica de demonstração', capabilities: [CONFIGURE], dataClasses: [] });
    await grantAccess(loader, {
      userId: `${PERSONA_USER_PREFIX}administrator`, profileId: profile.id, legalEntityIds: [site.legalEntityId],
      reason: 'Configuração da custódia médica fictícia da fábrica de Manaus',
    });
    const boundary = LocalDate.addMonths(story.anchor, -1);
    await recordCustody(ctx, { legalEntityId: site.legalEntityId, custodian: { kind: 'physician', name: 'Dra. Iara Vale (demonstração)' },
      contact: 'arquivo-anterior@example.test', from: LocalDate.addMonths(boundary, -12), to: boundary, successor: 'Dr. Bento Limoeiro (demonstração)', handoverId: null });
    await recordCustody(ctx, { legalEntityId: site.legalEntityId, custodian: { kind: 'physician', name: 'Dr. Bento Limoeiro (demonstração)' },
      contact: 'custodia@example.test', from: boundary, to: null, successor: null, handoverId: null });
  },
};
