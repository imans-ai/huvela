/**
 * Operation group `observations`'s part of the `competencies` area's demo, run by the area's
 * `demo.ts` after the library, scales, profiles and review results. Everything goes through the
 * group's entry points, the persona writes as the persona:
 *
 * - The manager persona (the production coordinator) opens the team matrix of her current reports
 *   and records direct assessments of "Operação segura de equipamentos" and "Qualidade e
 *   processos", each with a note, a month ago and last week, for about two thirds of them, so the
 *   matrix shows met, below and not assessed cells and the column counts mean something. Levels
 *   never fall below 3 for the personas, the people on leave or the person with restricted
 *   visibility.
 * - The employee persona (an operator) answers the direct assessment about him, declares an
 *   Observation of his own, and marks himself a Reference Person in safe equipment operation; the
 *   manager persona marks herself one in feedback.
 * - Training completed (`learning_completed`) Observations for three operators, with the record ids
 *   learning's demo uses when it lands (`learning:training-record:<relationship key>`).
 * - Two recruiting tags mapped to competencies, and the hand-over of the recent hire on trial
 *   adopted as a `selection` Observation.
 *
 * Text a customer would type is in Brazilian Portuguese.
 */
import { type DemoStory, asPersona, at } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { recordAssessments } from '../assessments';
import { STANDING_CAPABILITY } from '../kinds';
import { currentVersions } from '../library';
import { respondToAssessment } from './direct';
import { ASSESS_CAPABILITY } from './kinds';
import { teamMatrix } from './matrix';
import { myCompetencies } from './mine';
import { adoptFromHiring, declare, observe, saveTagMapping, setReferencePerson } from './observations';

const SAFE_OPERATION = 'OPERACAO-SEGURA';
const QUALITY = 'QUALIDADE-PROCESSOS';

const NOTES: Readonly<Record<string, readonly string[]>> = {
  [SAFE_OPERATION]: [
    'Faz o checklist da máquina antes de cada turno sem precisar de lembrete.',
    'Opera a injetora com segurança, mas ainda pede ajuda na troca de molde.',
    'Parou a linha ao ver a proteção da prensa aberta e avisou a manutenção.',
    'Usa os EPIs corretos; precisa reforçar o bloqueio de energia na limpeza.',
  ],
  [QUALITY]: [
    'Registra as não conformidades no sistema no mesmo turno.',
    'Conhece o procedimento de inspeção do lote, mas esquece o registro final.',
    'Sugeriu uma mudança no gabarito de inspeção que reduziu o retrabalho.',
  ],
};

/** A small stable hash, so levels are spread without following any attribute of the person. */
function spread(key: string): number {
  let hash = 11;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) % 100003;
  return hash;
}

async function versionOf(ctx: CommandContext, story: DemoStory, code: string): Promise<Id | null> {
  const id = story.id(`competencies:competency:${code}`);
  return (await currentVersions(ctx, [id])).get(id)?.version.id ?? null;
}

async function seed(ctx: CommandContext, story: DemoStory): Promise<void> {
  const protectedIds = new Set<Id>([
    ...story.personas.map(persona => persona.relationshipId),
    ...story.cases.onLeave.map(key => story.relationship(key).id),
    story.relationship(story.cases.visibilityRestriction).id,
  ]);
  const manager = { story, persona: 'manager' as const, permissions: [STANDING_CAPABILITY, ASSESS_CAPABILITY] };
  const employee = { story, persona: 'employee' as const, permissions: [STANDING_CAPABILITY] };

  // Direct assessments by the line manager, in two sittings.
  const sittings = [
    { date: story.date({ months: -1 }), codes: [SAFE_OPERATION], every: (index: number) => index % 3 !== 2 },
    { date: story.date({ days: -6 }), codes: [QUALITY], every: (index: number) => index % 2 === 0 },
  ];
  for (const sitting of sittings) {
    await at(ctx, sitting.date, past => asPersona(past, manager, async (as) => {
      const matrix = await teamMatrix(as, {});
      for (const [index, row] of matrix.rows.entries()) {
        if (!sitting.every(index)) continue;
        const levels = sitting.codes.flatMap((code) => {
          const column = matrix.columns.find(item => item.code === code);
          if (!column) return [];
          const value = (spread(`${row.relationshipId}:${code}`) % column.levels.length) + 1;
          const level = protectedIds.has(row.relationshipId) ? Math.max(value, 3) : value;
          const notes = NOTES[code] ?? [];
          const note = notes[spread(`${row.relationshipId}:note`) % notes.length] ?? 'Avaliado na rotina da linha.';
          return [{ competencyVersionId: column.versionId, level, note }];
        });
        if (levels.length === 0) continue;
        const employment = await people(as).employment(as, { relationshipId: row.relationshipId });
        if (!employment || LocalDate.isAfter(employment.start, sitting.date)) continue;
        await recordAssessments(as, { source: { kind: 'direct' }, relationshipId: row.relationshipId, levels });
      }
    }));
  }

  // The employee persona answers, declares and labels himself.
  await at(ctx, story.date({ days: -3 }), past => asPersona(past, employee, async (as) => {
    const mine = await myCompetencies(as, {});
    const direct = mine.relationships
      .flatMap(relationship => relationship.standing.entries)
      .find(entry => entry.assessed?.source.kind === 'direct' && entry.assessed.response === null);
    if (direct?.assessed) {
      await respondToAssessment(as, { assessmentId: direct.assessed.id, response: 'Obrigado. Na troca de molde ainda prefiro ter alguém do lado; quero fazer o curso no próximo mês.' });
    }
    await declare(as, {
      competencyId: story.id(`competencies:competency:${SAFE_OPERATION}`),
      note: 'Cobri a operação da empilhadeira durante as férias do colega, com acompanhamento do líder de turno.',
      observedOn: story.date({ months: -2 }),
    });
    await setReferencePerson(as, { competencyId: story.id(`competencies:competency:${SAFE_OPERATION}`), reference: true });
  }));
  await asPersona(ctx, manager, as => setReferencePerson(as, { competencyId: story.id('competencies:competency:FEEDBACK'), reference: true }));

  // Training completed, written by learning when it lands.
  const safeVersion = await versionOf(ctx, story, SAFE_OPERATION);
  if (safeVersion) {
    for (const key of ['relationship:operator-2', 'relationship:operator-4', 'relationship:operator-night']) {
      const relationship = story.relationship(key);
      if (!(await people(ctx).employment(ctx, { relationshipId: relationship.id }))) continue;
      await observe(ctx, {
        personId: relationship.personId,
        competencyVersionId: safeVersion,
        source: 'learning_completed',
        ref: { kind: 'learning.training_record', id: story.id(`learning:training-record:${relationship.key}`) },
        note: 'Treinamento de operação segura de prensas (8 h)',
        observedOn: story.date({ months: -3 }),
      });
    }
  }

  // Recruiting tags mapped to competencies, and the recent hire's hand-over.
  await saveTagMapping(ctx, { tag: 'empilhadeira', competencyId: story.id(`competencies:competency:${SAFE_OPERATION}`) });
  await saveTagMapping(ctx, { tag: 'iso 9001', competencyId: story.id(`competencies:competency:${QUALITY}`) });
  const recentHire = story.relationship(story.cases.recentHireOnTrial);
  if (await people(ctx).employment(ctx, { relationshipId: recentHire.id })) {
    await adoptFromHiring(ctx, {
      personId: recentHire.personId,
      tags: ['Empilhadeira', 'ISO 9001', 'Excel'],
      ref: { kind: 'recruiting.handover', id: story.id(`recruiting:handover:${recentHire.key}`) },
      observedOn: recentHire.start,
    });
  }
}

/** Run by the area's `demo.ts`. */
export const demo = { seed };
