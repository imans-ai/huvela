/**
 * Operation group `delivery`'s part of the `learning` area's demo: `null`, or `{ seed(ctx, story)
 * }` adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona } from '../../../demo';
import { deterministicId } from '../../../kernel/ids';
import { catalogue } from '../catalogue';
import { assign, request, saveRule } from './index';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const item = (await catalogue(ctx, {})).find(row => row.code === 'quality');
    if (!item) return;
    const relationship = story.relationship('relationship:operator');
    // The catalogue seed gives this persona the Learning Administrator Grant for Indústria.
    await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.learning.manage'] }, as => assign(as, {
      relationshipId: relationship.id, target: { kind: 'item', id: item.id }, origin: 'administrator',
      originRef: deterministicId(relationship.id, 'demo:learning:quality'), dueOn: story.date({ days: 14 }), reason: 'Prática de organização do posto',
    }));
    await saveRule(ctx, { name: '5S — turma piloto de Produção e Pessoas', target: { kind: 'item', id: item.id },
      audience: { groups: [], persons: [story.relationship('relationship:operator-3').personId, story.persona('hr_generalist').personId], exclusions: { groups: [], persons: [] } },
      effectiveOn: story.date({ days: -10 }), dueDays: 7, keepInSync: true,
    });
    for (const [persona, title, amount] of [
      ['employee', 'Leitura de indicadores de produção', '180.00'],
      ['hr_generalist', 'Facilitação de oficinas internas', '350.00'],
    ] as const) {
      await asPersona(ctx, { story, persona, permissions: ['huvela.learning.request'] }, as => request(as, {
        relationshipId: story.persona(persona).relationshipId, course: { kind: 'external', title, provider: 'Escola Fictícia Ipê',
          from: story.date({ days: 20 }), to: story.date({ days: 21 }), minutes: 180 },
        amount, currency: 'BRL', workingHours: true, justification: 'Aplicar o conteúdo na próxima oficina com a equipe.',
      }));
    }
  },
};
