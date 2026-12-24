/**
 * The `import` kernel module's facts in the shared demo story: two Import Runs of the demonstration
 * sheet (remote Work Locations), both inside their thirty days.
 *
 * - A committed run that created two remote teams, with its counts and the records it made.
 * - A failed run: between its validation and its commit somebody else created the same remote
 *   team by hand, so the commit found the plan changed, rolled back and named the row.
 * - Enough other runs for the list to page and filter: uploads not yet validated, runs validated
 *   and waiting for their commit, and runs whose validation found rows in error (a time zone
 *   written as a city). None of them is committed, so the structure is not touched.
 * - Two runs of one review of the remote teams that show every step of the run page, with ten rows
 *   in error of three problems (a time zone written as a city, a country written out instead of its
 *   two-letter code, a country left empty), two rows that update a team, one unchanged and two new
 *   teams:
 *   - one waiting for its mapping: the time zone header ("Fuso") matches no column, so the
 *     required column is missing until someone drags it across. The HR generalist uploads it, so
 *     its values are shown to them and withheld from others until the header is mapped;
 *   - one mapped and validated, with its rows in error, its updates and their diff.
 *
 * The jobs' work is run inline, in the runner's transaction, through the same functions the jobs
 * call. Read by `server/demo/seeds.ts`; never in the production bundle.
 */
import { type DemoSeed, asPersona } from '../../demo';
import type { CommandContext, Context } from '../http';
import type { Id } from '../ids';
import { createWorkLocation } from '../structure';
import { type LocalDate, TimeZone } from '../time';
import { DEMO_SHEET_CODE } from './demo-sheet';
import { commitRun, getRun, mapColumns, runCommit, runValidation, startRun, validateRun } from './runs';

const HEADER = 'Name [name],Country [country],Time zone [time_zone]';
const csv = (rows: readonly string[], header = HEADER) => Buffer.from([header, ...rows].join('\r\n'), 'utf8').toString('base64');

/** The review of the remote teams: ten rows in error, two updates, one unchanged row, two new teams. */
const REVIEW_ROWS = [
  'Equipe remota do Recife,BR,America/Fortaleza',
  'Equipa remota do Porto,PT,Atlantic/Azores',
  'Equipa remota de Lisboa,PT,Europe/Lisbon',
  'Equipe remota de Belo Horizonte,BR,America/Sao_Paulo',
  'Equipe remota de Manaus,BR,America/Manaus',
  'Equipe remota de Curitiba,BR,Curitiba',
  'Equipe remota de Salvador,BR,Salvador',
  'Equipe remota de Natal,BR,Natal',
  'Equipe remota de Belém,BR,Belém',
  'Equipe remota de Fortaleza,Brasil,America/Fortaleza',
  'Equipe remota de Goiânia,Brasil,America/Sao_Paulo',
  'Equipe remota de Maceió,BRA,America/Maceio',
  'Equipe remota de Vitória,,America/Sao_Paulo',
  'Equipe remota de Aracaju,,America/Maceio',
  'Equipe remota de Teresina,,America/Fortaleza',
] as const;

/** A review run: uploaded, given the demonstration sheet with the mapping named, and validated when asked. */
async function reviewRun(ctx: CommandContext, input: { id: Id; cutoverDate: LocalDate; file: string; header: string; columns: readonly (string | null)[]; validate: boolean }): Promise<void> {
  const started = await startRun(ctx, { id: input.id, mode: 'initial_load', cutoverDate: input.cutoverDate, files: [{ name: input.file, content: csv(REVIEW_ROWS, input.header) }] });
  const mapped = await mapColumns(ctx, { runId: started.id, files: [{ sheet: DEMO_SHEET_CODE, columns: [...input.columns] }] }, { expectedVersion: started.version });
  if (!input.validate) return;
  await validateRun(ctx, { runId: mapped.id }, { expectedVersion: mapped.version });
  await runValidation(ctx, mapped.id);
}

/** A run taken through upload, validation and the commit request, its jobs run inline. */
async function runThrough(ctx: Context, input: { id: Id; cutoverDate: LocalDate; rows: readonly string[] }, between?: () => Promise<void>): Promise<void> {
  const started = await startRun(ctx, {
    id: input.id,
    // Maintaining Work Locations does not establish an Opening State for workforce history.
    mode: 'changes',
    cutoverDate: input.cutoverDate,
    files: [{ name: `${DEMO_SHEET_CODE}.csv`, content: csv(input.rows) }],
  });
  await validateRun(ctx, { runId: started.id }, { expectedVersion: started.version });
  await runValidation(ctx, started.id);
  if (between) await between();
  const validated = await getRun(ctx, { runId: started.id });
  await commitRun(ctx, { runId: started.id }, { expectedVersion: validated.version });
  await runCommit(ctx, started.id);
}

const CITIES = [
  'Belo Horizonte', 'Curitiba', 'Fortaleza', 'Salvador', 'Manaus', 'Belém', 'Goiânia', 'Florianópolis', 'Porto Alegre', 'Natal',
  'Maceió', 'João Pessoa', 'Vitória', 'Campinas', 'Santos', 'Londrina', 'Joinville', 'Uberlândia', 'Aracaju', 'Teresina',
  'Cuiabá', 'Campo Grande', 'São Luís', 'Ribeirão Preto', 'Sorocaba', 'Niterói', 'Blumenau', 'Juiz de Fora',
] as const;

/** One of the runs that stop before the commit: uploaded only, validated, or validated with rows in error. */
async function runUntil(ctx: Context, input: { id: Id; cutoverDate: LocalDate; file: string; rows: readonly string[]; validate: boolean }): Promise<void> {
  const started = await startRun(ctx, { id: input.id, mode: 'initial_load', cutoverDate: input.cutoverDate, files: [{ name: input.file, content: csv(input.rows) }] });
  if (!input.validate) return;
  await validateRun(ctx, { runId: started.id }, { expectedVersion: started.version });
  await runValidation(ctx, started.id);
}

export const demo: DemoSeed = {
  dependsOn: ['structure'],
  async seed(ctx, story) {
    const cutoverDate = story.date({ days: -14 });
    await runThrough(ctx, {
      id: story.id('import:run-remote-teams'),
      cutoverDate,
      rows: ['Equipa remota de Lisboa,PT,Europe/Lisbon', 'Equipe remota do Recife,BR,America/Recife'],
    });
    await runThrough(ctx, {
      id: story.id('import:run-remote-porto'),
      cutoverDate,
      rows: ['Equipa remota do Porto,PT,Europe/Lisbon'],
    }, async () => {
      await createWorkLocation(ctx, { kind: 'remote', name: 'Equipa remota do Porto', country: 'PT', timeZone: TimeZone.parse('Europe/Lisbon') });
    });
    for (const [index, city] of CITIES.entries()) {
      const kind = index % 3;
      const number = String(index + 1).padStart(2, '0');
      await runUntil(ctx, {
        id: story.id(`import:run-remote-${number}`),
        cutoverDate,
        file: `locais-remotos-${number}.csv`,
        rows: [`Equipe remota de ${city},BR,${kind === 2 ? city : 'America/Sao_Paulo'}`],
        validate: kind !== 0,
      });
    }
    const handMapped = { id: story.id('import:run-review-hand-map'), cutoverDate, file: 'equipes-remotas-revisao.csv', header: 'Nome [name],País [country],Fuso', columns: ['name', 'country', null], validate: false };
    const uploaded = await asPersona(ctx, { story, persona: 'hr_generalist', permissions: ['huvela.import.prepare'] }, as => reviewRun(as, handMapped).then(() => true));
    if (uploaded === null) await reviewRun(ctx, handMapped);
    await reviewRun(ctx, {
      id: story.id('import:run-review-validated'),
      cutoverDate,
      file: 'equipes-remotas-revisao-validada.csv',
      header: HEADER,
      columns: ['name', 'country', 'time_zone'],
      validate: true,
    });
  },
};
