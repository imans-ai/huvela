import { type DemoSeed, asPersona } from '../../../demo';
import { Instant } from '../../../kernel/time';
import { openWindows, saveElection, submitElection } from './elections';
import { benefitCatalogue } from './ports';
import { MANAGE_CHOICES, OWN_CHOICES, publishProgramVersion, saveProgram } from './programs';
import { openWindow } from './windows';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const entity = story.legalEntities[0];
    if (!entity) return;
    const admin = story.persona('administrator').relationshipId;
    const roster = story.relationships.filter(row => row.legalEntityId === entity.id && row.id !== admin
      && row.kind === 'employee' && row.start <= story.anchor && !row.end);
    const personaRows = story.personas.flatMap(persona => roster.filter(row => row.id === persona.relationshipId));
    const invited = [...new Set([...personaRows, ...roster])].slice(0, 5);
    if (invited.length !== 5) return;
    const effectiveFrom = story.date({ days: 11 });
    const offers = await benefitCatalogue()?.(ctx, { relationshipId: invited[0]!.id, on: effectiveFrom });
    const food = offers?.find(offer => offer.category === 'meal' && offer.option === 'standard' && offer.eligible);
    const health = offers?.find(offer => offer.category === 'health' && offer.option === 'standard' && offer.eligible);
    if (!food || !health) return;
    await asPersona(ctx, { story, persona: 'administrator', permissions: [MANAGE_CHOICES, 'huvela.compensation.read'] }, async (as) => {
      const program = await saveProgram(as, { legalEntityId: entity.id, name: 'Taruvel Flex', terms: {
        unit: 'BRL', wallets: [{ code: 'food', limit: '600', categories: ['meal'] }, { code: 'flex', limit: '250', categories: ['health'] }],
        menu: [
          { code: 'meal', planId: food.planId, option: food.option, category: 'meal', wallet: 'food', price: '600', locked: true },
          { code: 'health', planId: health.planId, option: health.option, category: 'health', wallet: 'flex', price: '220' },
        ], defaults: [],
      } });
      const version = await publishProgramVersion(as, { programId: program.id });
      await openWindow(as, { programVersionId: version.id, kind: 'annual', relationshipIds: invited.map(({ id }) => id),
        opensAt: ctx.clock.now(), closesAt: Instant.parse(`${story.date({ days: 10 })}T21:00:00Z`), effectiveFrom });
    });
    for (const [index, persona] of story.personas.filter(persona => invited.some(row => row.id === persona.relationshipId)).entries()) {
      if (index > 3) break;
      await asPersona(ctx, { story, persona: persona.key, permissions: [OWN_CHOICES, 'huvela.compensation.read'] }, async (as) => {
        const [window] = await openWindows(as, { self: true, relationshipId: persona.relationshipId });
        if (!window) return;
        const saved = await saveElection(as, { electionId: window.electionId, codes: index % 2 === 0 ? ['health'] : [] });
        if (index < 3) await submitElection(as, { electionId: saved.id });
      });
    }
  },
};
