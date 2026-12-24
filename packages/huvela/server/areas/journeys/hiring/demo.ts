/**
 * Operation group `hiring`'s part of the `journeys` area's demo ("Demo data": Hiring Cases),
 * written through the group's own write paths, acting as the administrator persona (who reads and
 * changes personal data under a Grant over the whole group), with case ids derived from story keys
 * (`journeys:hiring-…`):
 *
 * - The developer who starts in 3 days (remote), whose relationship the people area confirmed:
 *   formalized, her sections confirmed from what is on file, the employment contract waiting for
 *   its signed copy and the admission exam not recorded, so she is not Cleared to Start. Her
 *   onboarding Journey opens at formalization (the onboarding part then fills it).
 * - The production operator for Manaus who starts in 9 days: in review, his home address returned
 *   once with a reason and sent again.
 * - The analyst for Lisbon on the `generic` pack who starts in 35 days: HR entered her address for
 *   her (assisted entry).
 * - The intern who starts in 5 days: her relationship is confirmed and her onboarding is open.
 * - The candidate who withdrew: a case opened from the new-person page and cancelled before his
 *   relationship was drafted.
 *
 * Not seeded: the developer's early Host User (no entry point records a Host User Huvela has not
 * seen sign in), so "My hiring" shows once a developer links their own user to her in Access.
 * Over a fake people port (a test loading a few seeds) the part does nothing. Text a person or HR
 * would type is in Brazilian Portuguese (European Portuguese for Lisbon).
 */
import { type DemoStory, asPersona } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import {
  type CaseRow, adoptConfirmed, cancelCase, completeFormalization, findCase, openCase, refreshState, sectionRowsOf, sectionsFor,
} from './cases';
import { generateMissing } from './kit';
import { definitionOf, writeReview, writeSubmission } from './sections';

const PERMISSIONS = ['huvela.people.view', 'huvela.people.manage', 'huvela.hiring.view', 'huvela.hiring.manage', 'huvela.documents.view', 'huvela.documents.manage', 'huvela.self.use'] as const;

/** A section of the case, as it stands. */
async function sectionOf(ctx: CommandContext, row: CaseRow, key: string) {
  return (await sectionRowsOf(ctx, row.id, { lock: true })).find(item => item.sectionKey === key) ?? null;
}

/** HR confirms what is on file, and enters and accepts what is not, with the values given. */
async function confirmAll(ctx: CommandContext, row: CaseRow, values: Readonly<Record<string, Readonly<Record<string, string>>>>): Promise<void> {
  for (const definition of sectionsFor(row.kind)) {
    let section = await sectionOf(ctx, row, definition.key);
    if (!section || section.state === 'accepted') continue;
    if (section.state !== 'on_file') {
      const given = values[definition.key];
      if (!given) continue;
      section = await writeSubmission(ctx, row, section, definition, { values: given, by: 'staff' });
    }
    await writeReview(ctx, row, section, definition, { outcome: 'accept', reason: null });
  }
}

/** Sends a section as HR (assisted entry) and, when a reason is given, returns it once and sends it again. */
async function sendSection(ctx: CommandContext, row: CaseRow, key: string, values: Readonly<Record<string, string>>, returned?: string): Promise<void> {
  const definition = definitionOf(row, key);
  let section = await sectionOf(ctx, row, key);
  if (!section || section.state === 'accepted') return;
  section = await writeSubmission(ctx, row, section, definition, { values, by: 'staff' });
  if (!returned) return;
  section = await writeReview(ctx, row, section, definition, { outcome: 'return', reason: returned });
  await writeSubmission(ctx, row, section, definition, { values, by: 'staff' });
}

async function opened(ctx: CommandContext, story: DemoStory, key: string, relationshipKey: string): Promise<CaseRow> {
  const relationship = story.relationship(relationshipKey);
  const result = await openCase(ctx, { id: story.id(`journeys:hiring-${key}`), personId: relationship.personId, relationshipId: relationship.id });
  return findCase(ctx, result.caseId, { lock: true });
}

const LISBON_ADDRESS = { line1: 'Rua das Amoreiras Inventadas, 41, 2.º Esq.', district: 'Campo de Ourique', city: 'Lisboa', postalCode: '1250-000', country: 'PT' };

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const hr = await asPersona(ctx, { story, persona: 'administrator', permissions: [...PERMISSIONS] }, async as => as);
    if (!hr) return;

    const developer = story.relationship(story.cases.preHire);
    if (!developer.draft) {
      const row = await adoptConfirmed(hr, { id: story.id('journeys:hiring-developer'), personId: developer.personId, relationshipId: developer.id });
      await confirmAll(hr, row, {});
      await generateMissing(hr, row);
      await completeFormalization(hr, await findCase(hr, row.id, { lock: true }), { confirm: false });
    }

    const operator = await opened(hr, story, 'operator', story.cases.preHireOperator);
    await sendSection(hr, operator, 'people.address', {
      line1: 'Rua do Jequitibá Inventado, 210, casa 2',
      district: 'Cidade Nova',
      city: 'Manaus',
      region: 'AM',
      postalCode: '69000-000',
      country: 'BR',
    }, 'O número da casa não confere com o comprovante de residência enviado. Corrija o número ou envie outro comprovante.');
    await refreshState(hr, await findCase(hr, operator.id, { lock: true }));

    const analyst = await opened(hr, story, 'analyst', story.cases.preHireAnalyst);
    await sendSection(hr, analyst, 'people.address', LISBON_ADDRESS);
    await refreshState(hr, await findCase(hr, analyst.id, { lock: true }));

    const internship = story.relationship(story.cases.preHireIntern);
    const intern = await adoptConfirmed(hr, { id: story.id('journeys:hiring-intern'), personId: internship.personId, relationshipId: internship.id });
    await confirmAll(hr, intern, {});
    await generateMissing(hr, intern);
    await completeFormalization(hr, await findCase(hr, intern.id, { lock: true }), { confirm: false });

    const candidate: Id = story.id(story.cases.candidate);
    const withdrawn = await openCase(hr, { id: story.id('journeys:hiring-withdrawn'), personId: candidate });
    await cancelCase(hr, await findCase(hr, withdrawn.caseId, { lock: true }), 'O candidato desistiu da vaga antes de a admissão começar.');
  },
};
