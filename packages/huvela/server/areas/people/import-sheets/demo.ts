/**
 * Operation group `import-sheets`'s part of the `people` area's demo: the migration of the Lisbon
 * entity's newest people, so the Opening State can be seen.
 *
 * - A committed Import Run for Taruvel Europa, cut over on the first day of last month: two people
 *   joining the Europe Sales team and one who already left. Their relationships start on their
 *   real admission dates; their unit, Job, workplace and contract terms read "unknown" before the
 *   cutover and are marked as imported (the run is their origin). Their reporting line comes from
 *   the second pass (the managers sheet). No Movement exists for them.
 * - A failed run inside its thirty days: between its validation and its commit somebody recorded
 *   the same person by hand, so the commit found its plan changed, rolled back and named the row.
 *
 * Everything goes through the `import` kernel's commands, with the jobs' work run inline, and the
 * group's own sheets. The people are fictional and new to the story (written in European
 * Portuguese, as a Lisbon customer would type them). Never in the production bundle.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { commitRun, getRun, runCommit, runValidation, startRun, validateRun } from '../../../kernel/import';
import { getLegalEntity, listEstablishments } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { getJob, listCostCentres } from '../../org';
import { insertPerson } from '../identity/persons/persons';
import { findRelationship } from '../relationships/core/rows';

const EUROPA = 'legal-entity:taruvel-europa';

/** A CSV file of one sheet: stable column codes as headers, every cell quoted. */
function csvFile(sheet: string, rows: readonly Readonly<Record<string, string>>[]): { name: string; content: string } {
  const columns = [...new Set(rows.flatMap(row => Object.keys(row)))];
  const quote = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const lines = [columns.join(','), ...rows.map(row => columns.map(code => quote(row[code] ?? '')).join(','))];
  return { name: `${sheet}.csv`, content: Buffer.from(lines.join('\r\n'), 'utf8').toString('base64') };
}

/** A run taken through upload, validation and the commit, its jobs run inline. */
async function runThrough(ctx: CommandContext, input: { id: Id; cutoverDate: LocalDate; historyCompleteSince?: LocalDate; files: readonly { name: string; content: string }[] }, between?: () => Promise<void>): Promise<void> {
  const started = await startRun(ctx, { ...input, mode: 'initial_load', files: [...input.files] });
  await validateRun(ctx, { runId: started.id }, { expectedVersion: started.version });
  await runValidation(ctx, started.id);
  if (between) await between();
  const validated = await getRun(ctx, { runId: started.id });
  await commitRun(ctx, { runId: started.id }, { expectedVersion: validated.version });
  await runCommit(ctx, started.id);
}

/** A unit's path from the top of the story's tree. */
function pathOf(story: DemoStory, key: string): string {
  const names: string[] = [];
  let current: string | null = key;
  while (current) {
    const unit = story.unit(current);
    names.unshift(unit.name);
    current = unit.parentKey;
  }
  return names.join(' / ');
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const entity = await getLegalEntity(ctx, { id: story.legalEntity(EUROPA).id });
    const [office] = (await listEstablishments(ctx, { legalEntityId: entity.id, includeInactive: true })).filter(item => item.headOffice);
    const job = await getJob(ctx, { id: story.job('job:sales-representative').id });
    const assistant = await getJob(ctx, { id: story.job('job:administrative-assistant').id });
    const centre = (await listCostCentres(ctx, { includeInactive: true })).find(item => item.id === story.costCentres.find(cost => cost.key === 'cost-centre:lisboa')?.id);
    const manager = await findRelationship(ctx, story.relationship('relationship:europe-manager').id);
    if (!office || !centre || manager.registrationNumber === null) return;

    const cutoverDate = LocalDate.parse(`${story.date({ months: -1 }).slice(0, 7)}-01`);
    const unitPath = pathOf(story, 'unit:europe-sales');
    const legalEntity = { legal_entity_country: entity.country, legal_entity_tax_id: entity.taxId };
    const people = [
      { key: 'import-sheets:person:ines', legal: 'Inês Carvalho Sousa', given: 'Inês', family: 'Carvalho Sousa', sex: 'female', birth: story.date({ years: -31, months: -4 }), number: 'EU0901', admission: story.date({ years: -2, months: -3 }), job: job.code, lastDay: '' },
      { key: 'import-sheets:person:duarte', legal: 'Duarte Faria Lopes', given: 'Duarte', family: 'Faria Lopes', sex: 'male', birth: story.date({ years: -27, months: -9 }), number: 'EU0902', admission: story.date({ years: -1, months: -2 }), job: assistant.code, lastDay: '' },
      { key: 'import-sheets:person:beatriz', legal: 'Beatriz Neves Rocha', given: 'Beatriz', family: 'Neves Rocha', sex: 'female', birth: story.date({ years: -35, months: -1 }), number: 'EU0903', admission: story.date({ years: -2, months: -10 }), job: job.code, lastDay: story.date({ months: -5 }) },
    ].map(person => ({ ...person, nif: story.fictionalNif(person.key, 'person') }));

    const persons = csvFile('people.persons', people.map(person => ({
      identifier_scheme: 'tax_id',
      identifier_country: 'PT',
      identifier_value: person.nif,
      legal_name: person.legal,
      given_names: person.given,
      family_names: person.family,
      sex: person.sex,
      birth_date: person.birth,
      nationalities: 'PT',
    })));
    const relationships = csvFile('people.relationships', people.map(person => ({
      person_identifier_scheme: 'tax_id',
      person_identifier_country: 'PT',
      person_identifier_value: person.nif,
      ...legalEntity,
      registration_number: person.number,
      kind: 'employee',
      admission_date: person.admission,
      last_day: person.lastDay,
      contract_type: 'indefinite',
      weekly_hours: '40',
      establishment_registration_number: person.lastDay ? '' : office.registrationNumber,
      arrangement: person.lastDay ? '' : 'hybrid',
      unit_path: unitPath,
      job_code: person.job,
      cost_allocation: person.lastDay ? '' : centre.code,
    })));
    const managers = csvFile('people.managers', people.filter(person => !person.lastDay).map(person => ({
      ...legalEntity,
      registration_number: person.number,
      reporting_mode: 'explicit',
      manager_registration_number: manager.registrationNumber!,
    })));
    // Admissions and exits cover the reporting year. Placement and terms remain unknown before cutover.
    const historyCompleteSince = LocalDate.startOfMonth(story.date({ months: -13 }));
    await runThrough(ctx, { id: story.id('import-sheets:run:lisboa'), cutoverDate, historyCompleteSince, files: [persons, relationships, managers] });

    // The failed run: the person is recorded by hand between validation and commit.
    const late = { nif: story.fictionalNif('import-sheets:person:matilde', 'person'), legal: 'Matilde Antunes Reis', given: 'Matilde', family: 'Antunes Reis' };
    const latePersons = csvFile('people.persons', [{ identifier_scheme: 'tax_id', identifier_country: 'PT', identifier_value: late.nif, legal_name: late.legal, given_names: late.given, family_names: late.family }]);
    await runThrough(ctx, { id: story.id('import-sheets:run:lisboa-late'), cutoverDate, files: [latePersons] }, async () => {
      await insertPerson(ctx, {
        civilIdentity: { legalName: late.legal, givenNames: late.given, familyNames: late.family, from: cutoverDate },
        identifiers: [{ scheme: 'tax_id', issuingCountry: 'PT', value: late.nif, source: 'hr' }],
      });
    });
  },
};
