/**
 * Operation group `spaces`'s part of the `intranet` area's demo, through the group's own write
 * path, with ids derived from story keys (`intranet:space:…`):
 *
 * - the Company Space (built in);
 * - Rule-bound Spaces: "Fábrica Manaus" (everyone working at the Manaus Establishment, the agency's
 *   external workers included, with no owner), "Tecnologia" (the Technology unit, owned by its
 *   Unit Head) and "Produção" (the Production unit, owned by the production coordinator, the
 *   manager persona);
 * - the Communities and their memberships.
 *
 * The Mural is made by the first post of the `interactions` demo and the Welcome Space by the
 * reference defaults; the demo has no Representatives' Board.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { endMembership, writeCommunity } from './communities';
import { ensureCompanySpace, findSpace, writeSpace } from './spaces';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    await ensureCompanySpace(ctx);
    await writeSpace(ctx, {
      newId: story.id('intranet:space:fabrica-manaus'),
      name: 'Fábrica Manaus',
      description: 'Avisos da fábrica para quem trabalha em Manaus, incluindo a equipe da agência.',
      audience: { groups: [[{ kind: 'establishment', values: [story.establishment('establishment:manaus').id] }]] },
    });
    await writeSpace(ctx, {
      newId: story.id('intranet:space:tecnologia'),
      name: 'Tecnologia',
      description: 'Comunicados da área de Tecnologia.',
      boundUnitId: story.unit('unit:technology').id,
    });
    await writeSpace(ctx, {
      newId: story.id('intranet:space:producao'),
      name: 'Produção',
      description: 'Escalas, turnos e avisos da Produção.',
      boundUnitId: story.unit('unit:production').id,
    });
    const personId = story.id('person:adriana-cavalcante');
    for (const [key, name, joinMode] of [['reading', 'Clube de leitura', 'open'], ['hiking', 'Trilhas do Taruvel', 'open'], ['garden', 'Horta comunitária', 'closed'], ['photography', 'Oficina de fotografia', 'closed'], ['chess', 'Clube do xadrez', 'closed']] as const) {
      const id = await writeCommunity(ctx, { newId: story.id(`intranet:community:${key}`), name, description: null, joinMode, audienceVersionId: null, personId });
      if (key === 'chess') await endMembership(ctx, await findSpace(ctx, id), personId);
    }
  },
};
