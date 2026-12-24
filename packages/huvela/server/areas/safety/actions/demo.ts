/**
 * Operation group `actions`'s part of the `safety` area's demo: `null`, or `{ seed(ctx, story) }`
 * adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona } from '../../../demo';
import { LocalDate } from '../../../kernel/time';
import { recordAuthorityNotice, recordInspection } from './index';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const site = story.establishments.find(row => row.key === 'establishment:manaus');
    const worker = site && story.relationships.find(row => row.establishmentId === site.id && !row.draft && row.start <= story.anchor && (!row.end || row.end >= story.anchor));
    if (!site || !worker) return;
    // The exposure seed grants this persona the Safety Professional profile for Indústria.
    await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.safety.actions_manage', 'huvela.tasks.use'] }, async (as) => {
      const dueOn = LocalDate.addDays(story.anchor, 7);
      const correction = { ownerPersonId: worker.personId, dueOn, controlLevel: 'engineering' } as const;
      await recordInspection(as, { establishmentId: site.id, inspectorPersonId: story.persona('administrator').personId, on: story.anchor, items: [
        { label: 'Vias de emergência desobstruídas', result: 'ok' },
        { label: 'Barreira de proteção na doca', result: 'not_ok', correction },
      ] });
      await recordAuthorityNotice(as, {
        establishmentId: site.id, authority: 'Autoridade de inspeção fictícia', kind: 'notice', receivedOn: story.anchor,
        deadlines: [dueOn], corrections: [{ ...correction, controlLevel: 'administrative' }],
      });
    });
  },
};
