/**
 * Operation group `profile`'s part of the `career` area's demo: `null`, or `{ seed(ctx, story) }`
 * adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona } from '../../../demo';
import { myCareer, saveProfile, share } from './index';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const profiles = [
      { persona: 'employee', aspiration: 'Quero me preparar para orientar novos operadores no turno.', direction: 'leadership' },
      { persona: 'manager', aspiration: 'Quero aprofundar minha experiência em melhoria de processos.', direction: 'specialist' },
      { persona: 'hr_generalist', aspiration: 'Quero conhecer melhor o trabalho das equipes de produção.', direction: 'broaden' },
    ] as const;
    for (const item of profiles) {
      await asPersona(ctx, { story, persona: item.persona, permissions: ['huvela.career.self'] }, async (actor) => {
        const existing = await myCareer(actor, {});
        const relationship = existing.relationships[0];
        if (!relationship || existing.profile) return;
        await saveProfile(actor, { relationshipId: relationship.relationshipId, aspiration: item.aspiration,
          interest: { target: { kind: 'direction', ref: item.direction } }, mobility: { relocation: 'no', openToOpportunities: true } });
        if (item.persona === 'employee' && relationship.managerPersonId) await share(actor, { relationshipId: relationship.relationshipId, part: 'interests', audience: 'manager', enabled: true });
      });
    }
  },
};
