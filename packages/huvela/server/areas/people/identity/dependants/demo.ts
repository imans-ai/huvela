/**
 * Operation group `identity/dependants`'s part of the `people` area's demo, through the group's own
 * write path with ids derived from story keys:
 *
 * - The parent with dependants (`cases.parentWithDependants`): a spouse with no Designation and two
 *   children, each designated for the demonstration purpose (`people.demo_school_support`). The
 *   older child's evidence falls due in twelve days (no statement attached yet); the younger
 *   child's Designation starts next month.
 * - The shared child (`cases.sharedChildParents`): two employed parents each record the same child
 *   (same name and birth date) and designate them for the same exclusive purpose: the second
 *   Designation returns the warning, which the Dependants tab shows.
 *
 * No more than the minimum about minors: a name, a birth date and the relation; no Identifier.
 * Relations are taken from the serving pack's list at seed time, never typed here.
 */
import type { DemoStory } from '../../../../demo';
import type { CommandContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { insertActiveDependant } from './dependants';
import { insertActiveDesignation } from './designations';
import { dependantsToday } from './kinds';
import { DEMO_PURPOSE } from './purposes';
import { dependantRules } from './rows';

/** The serving pack's code for a relation, by the first of the candidate codes it offers, else its first relation. */
function relationCode(relations: readonly { code: string }[], candidates: readonly string[]): string {
  for (const candidate of candidates) {
    if (relations.some(item => item.code === candidate)) return candidate;
  }
  return relations[0]?.code ?? candidates[0]!;
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const rules = await dependantRules(ctx, dependantsToday(ctx));
    const child = relationCode(rules.relations, ['child', '03']);
    const spouse = relationCode(rules.relations, ['spouse_or_partner', '01']);

    const parent = story.relationship(story.cases.parentWithDependants);
    const designate = async (key: string, dependantId: Id, relationshipId: Id, validFrom: { days?: number; months?: number }, schoolYear: string) =>
      insertActiveDesignation(ctx, {
        id: story.id(`people:designation:${key}`),
        dependantId,
        purpose: DEMO_PURPOSE,
        scope: 'relationship',
        relationshipId,
        validFrom: story.date(validFrom),
        data: { school_year: schoolYear },
      });

    await insertActiveDependant(ctx, {
      id: story.id('people:dependant:parent-spouse'),
      personId: parent.personId,
      name: 'Juliana Prates Sobral',
      birthDate: story.date({ years: -38, months: -4 }),
      relation: spouse,
    });
    const older = await insertActiveDependant(ctx, {
      id: story.id('people:dependant:parent-child-older'),
      personId: parent.personId,
      name: 'Heitor Prates Sobral',
      birthDate: story.date({ years: -11, months: -2 }),
      relation: child,
    });
    const younger = await insertActiveDependant(ctx, {
      id: story.id('people:dependant:parent-child-younger'),
      personId: parent.personId,
      name: 'Lívia Prates Sobral',
      birthDate: story.date({ years: -6, months: -7 }),
      relation: child,
    });
    // Started 18 days ago with no statement attached: due in twelve days.
    await designate('parent-child-older', older, parent.id, { days: -18 }, '6º ano');
    await designate('parent-child-younger', younger, parent.id, { months: 1 }, '1º ano');

    const [first, second] = story.cases.sharedChildParents.map(key => story.relationship(key));
    if (!first || !second) return;
    const birthDate = story.date({ years: -8, months: -5 });
    for (const [index, holder] of [first, second].entries()) {
      const dependantId = await insertActiveDependant(ctx, {
        id: story.id(`people:dependant:shared-child-${index + 1}`),
        personId: holder.personId,
        name: 'Benício Maia Fonseca',
        birthDate,
        relation: child,
      });
      await designate(`shared-child-${index + 1}`, dependantId, holder.id, { months: -(4 - index) }, '3º ano');
    }
  },
};
