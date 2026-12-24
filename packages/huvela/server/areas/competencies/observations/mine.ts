/**
 * For me › My competencies: the signed-in person's own standing per relationship in force today,
 * with direct assessments they may answer, their Observations and their Reference Person labels,
 * all through the self rule.
 */
import { linkedPersonOf } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { type StandingView, standing } from '../assessments';
import { competenciesToday } from '../kinds';
import { type PersonObservationsView, observations } from './observations';

export interface MyCompetenciesView {
  readonly personId: Id;
  readonly on: LocalDate;
  readonly relationships: readonly { readonly relationshipId: Id; readonly legalEntityName: string; readonly standing: StandingView }[];
  readonly observations: PersonObservationsView;
}

export const myCompetencies = defineQuery('competencies.myCompetencies', async (ctx, _input: Record<string, never>): Promise<MyCompetenciesView> => {
  const personId = await linkedPersonOf(ctx);
  if (!personId) {
    throw new HuvelaError('no_access', { i18nKey: 'huvela.competencies.errors.not_linked', message: 'competencies: the actor is linked to no Person', details: { rule: 'competencies.not_linked' } });
  }
  const on = competenciesToday(ctx);
  const relationships: MyCompetenciesView['relationships'][number][] = [];
  for (const relationship of await people(ctx).relationshipsOf(ctx, { personId, on })) {
    const entity = await getLegalEntity(ctx, { id: relationship.legalEntityId });
    relationships.push({
      relationshipId: relationship.relationshipId,
      legalEntityName: entity.displayName,
      standing: await standing(ctx, { relationshipId: relationship.relationshipId, date: on }),
    });
  }
  return { personId, on, relationships, observations: await observations(ctx, { personId }) };
});
