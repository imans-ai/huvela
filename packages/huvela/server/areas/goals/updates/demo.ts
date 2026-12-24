/**
 * Operation group `updates`'s part of the `goals` area's demo (the second share): Goal Updates on
 * the goals the plans part activated, through the group's own write path at the day each happened
 * (`at`), with ids derived from story keys (`goals:update:<goal>:<n>`). Read by the area's
 * `demo.ts`; never in the production bundle. Notes are what a customer would have typed, in
 * Brazilian Portuguese, about the work.
 *
 * - The plant operator's rework goal: a deep history every two weeks, one update recorded by his
 *   coordinator for him (Readings only), and one corrected with its reason.
 * - The coordinator's downtime goal: declared at risk, with the obstacle in the work.
 * - The payroll analyst's automation goal: one update long ago and nothing since, so it is Stale.
 * - The plant's scrap goal: a decreasing rate, and the weekly inspections line with one week not
 *   observed (unknown, never zero) and one below the limit.
 * - The Organization's scrap goal: a decreasing metric read above its start, so its attainment is
 *   negative and its progress zero, declared off track.
 * - Revenue in BRL, a milestone of the operator's safety path, and the plant cycle's line 2.
 *
 * No ranking, no score, no per-person activity metric, no medical or union content in notes.
 */
import { and, asc, eq } from 'drizzle-orm';
import { type DemoStory, at } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { findGoal } from '../plans/goals';
import { goalsKeyResult } from '../plans/schema';
import type { DeclaredStatus, NoteInput } from './domain/update';
import { type UpdateRow, type Writer, writeCorrection, writeUpdate } from './updates';

interface DemoReading {
  /** The line's position in the goal. */
  readonly line: number;
  readonly value?: string;
  readonly milestones?: readonly number[];
  readonly done?: boolean;
}

interface DemoUpdate {
  readonly days: number;
  readonly status?: DeclaredStatus;
  readonly readings?: readonly DemoReading[];
  readonly note?: NoteInput;
  /** Recorded by someone else for the owner (a relationship key of the story). */
  readonly by?: string;
  /** Corrected the same day, with this reason and these Readings. */
  readonly corrected?: { readonly reason: string; readonly readings: readonly DemoReading[] };
}

const UPDATES: Readonly<Record<string, readonly DemoUpdate[]>> = {
  'operador-retrabalho': [
    { days: -84, status: 'on_track', readings: [{ line: 0, value: '5.8' }], note: { progress: 'Comecei a separar as embalagens com defeito por turno.' } },
    { days: -70, status: 'on_track', readings: [{ line: 0, value: '5.4' }] },
    { days: -56, readings: [{ line: 0, value: '5.1' }], by: 'relationship:production-coordinator' },
    { days: -42, status: 'at_risk', readings: [{ line: 0, value: '5.3' }], note: { obstacles: 'O bico dosador da envasadora voltou a entupir na troca de lote.', nextSteps: 'Pedir à manutenção a troca preventiva do bico.' } },
    { days: -28, status: 'on_track', readings: [{ line: 0, value: '4.6' }], corrected: { reason: 'Digitei o retrabalho da semana errada.', readings: [{ line: 0, value: '4.8' }] } },
    { days: -14, status: 'on_track', readings: [{ line: 0, value: '4.2' }], note: { progress: 'Com o bico novo, o retrabalho caiu nas duas últimas semanas.' } },
  ],
  'coordenadora-paradas': [
    { days: -60, status: 'on_track', readings: [{ line: 0, value: '36' }] },
    { days: -30, status: 'on_track', readings: [{ line: 0, value: '33' }] },
    { days: -10, status: 'at_risk', readings: [{ line: 0, value: '34' }], note: { obstacles: 'A peça de reposição do compressor da linha 1 está em falta no fornecedor.', nextSteps: 'Avaliar um segundo fornecedor com Compras.' } },
  ],
  'analista-folha-conferencia': [
    { days: -75, status: 'on_track', readings: [{ line: 0, done: false }], note: { progress: 'Regras de conferência levantadas com a contabilidade.' } },
  ],
  'fabrica-refugo': [
    { days: -35, status: 'on_track', readings: [{ line: 0, value: '4.7' }, { line: 1, value: '97' }] },
    { days: -28, readings: [{ line: 1, value: '96' }] },
    { days: -14, status: 'on_track', readings: [{ line: 0, value: '4.4' }, { line: 1, value: '93' }], note: { obstacles: 'Duas inspeções adiadas pela parada programada.' } },
    { days: -7, readings: [{ line: 1, value: '98' }] },
  ],
  'refugo-plantas': [
    { days: -40, status: 'at_risk', readings: [{ line: 0, value: '5.1' }] },
    { days: -12, status: 'off_track', readings: [{ line: 0, value: '5.2' }], note: { progress: 'Manaus melhorou; a planta de Curitiba piorou com o novo fornecedor de resina.' } },
  ],
  'receita': [
    { days: -45, status: 'on_track', readings: [{ line: 0, value: '184000000' }] },
    { days: -15, status: 'on_track', readings: [{ line: 0, value: '186500000' }] },
  ],
  'operador-trilha': [
    { days: -20, status: 'on_track', readings: [{ line: 0, milestones: [0] }], note: { progress: 'Módulo de bloqueio e etiquetagem concluído.' } },
  ],
  'producao-linha-2': [
    { days: -50, status: 'on_track', readings: [{ line: 0, value: '12' }] },
    { days: -18, status: 'on_track', readings: [{ line: 0, value: '10' }] },
  ],
};

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    for (const [key, updates] of Object.entries(UPDATES)) {
      const goalId = story.id(`goals:goal:${key}`);
      const goal = await findGoal(ctx, goalId);
      if (!goal || goal.state !== 'active') continue;
      const lines = await ctx.tx.select().from(goalsKeyResult)
        .where(and(eq(goalsKeyResult.organizationId, ctx.organization.id), eq(goalsKeyResult.goalId, goalId)))
        .orderBy(asc(goalsKeyResult.position));
      const readingsOf = (readings: readonly DemoReading[] = []) => readings.flatMap((reading) => {
        const line = lines[reading.line];
        if (!line) return [];
        const milestones = reading.milestones?.flatMap(position => (line.milestones[position] ? [line.milestones[position]!.id] : []));
        return [{ keyResultId: line.id, value: reading.value ?? null, milestonesDone: milestones ?? null, done: reading.done ?? null }];
      });
      const ownerPersonId = (goal.ownerPersonId ?? goal.accountablePersonId) as Id;
      const ownerRelationshipId = (goal.ownerRelationshipId ?? goal.accountableRelationshipId) as Id;
      const owner: Writer = { rights: { as: 'owner' }, personId: ownerPersonId, relationshipId: ownerRelationshipId };
      for (const [index, item] of updates.entries()) {
        // An update falls inside the goal's dates and before the load; one that would not is left out.
        const asOf = story.date({ days: item.days });
        if (LocalDate.isBefore(asOf, goal.startsOn) || LocalDate.isAfter(asOf, goal.dueOn)) continue;
        const writer: Writer = item.by
          ? { rights: { as: 'on_behalf', mayDeclareStatus: false }, personId: story.relationship(item.by).personId, relationshipId: story.relationship(item.by).id }
          : owner;
        const row: UpdateRow = await at(ctx, asOf, past => writeUpdate(past, {
          goalId,
          asOf,
          status: item.by ? null : item.status ?? null,
          readings: readingsOf(item.readings),
          note: item.note ?? null,
        }, { writer, newId: story.id(`goals:update:${key}:${index}`) }));
        if (item.corrected) {
          const corrected = item.corrected;
          await at(ctx, asOf, past => writeCorrection(past, { updateId: row.id, reason: corrected.reason, readings: readingsOf(corrected.readings) }, { writer, newId: story.id(`goals:update:${key}:${index}:correction`) }));
        }
      }
    }
  },
};
