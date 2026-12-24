/**
 * Operation group `offboarding`'s part of the `journeys` area's demo,
 * written through the group's own write paths, acting as the administrator persona (who holds
 * `huvela.offboarding.undisclosed` under a Grant over the whole group), with case ids derived from
 * story keys (`journeys:offboarding-…`):
 *
 * - The resignation ending in 12 days (the people area applied its termination): communicated, a
 *   Notice Record with worked notice, the Journey open, the Work Hand-over half done and the Exit
 *   Conversation scheduled.
 * - The sales representative dismissed five months ago: communicated while its Journey still has
 *   Statutory Items to complete, no Rehire Note.
 * - An undisclosed dismissal in `planning` in Curitiba, asked for by the logistics manager: a
 *   Need-to-know List of two (the administrator and the manager), the plan with its draft
 *   termination, and a Dismissal Assessment with the representation source attested and the
 *   others still waiting. Nobody else is told, the HR generalist persona included.
 *
 * Not seeded: the equipment returns and the access removal of the resignation, and an Alumni
 * Membership. Over a fake people port (a test loading a few seeds) the part does nothing. Text HR
 * would type is in Brazilian Portuguese.
 */
import { type DemoStory, asPersona } from '../../../demo';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../../kernel/time';
import type { TerminationInitiator, TerminationModality } from '../../people';
import { startJourney } from '../engine/journeys';
import { closeCase, offerExitConversation, openStatutoryItems, saveHandover } from './after';
import { attest, computeAssessment } from './assessment';
import { type CaseRow, type Relationship, addMember, auditSubject, findCase, insertCase, openOwnCase, updateCase } from './cases';
import { writeCommunication } from './communication';
import type { Regime } from './domain/model';
import { referenceDatesOf, writeNotice } from './notice';
import { planOffboarding } from './planning';
import { journeysCommunication, journeysOffboardingCase } from './schema';

const PERMISSIONS = [
  'huvela.people.view', 'huvela.people.manage', 'huvela.movements.manage', 'huvela.movements.request', 'huvela.journeys.view', 'huvela.journeys.manage', 'huvela.offboarding.view',
  'huvela.offboarding.manage', 'huvela.offboarding.undisclosed', 'huvela.time_off.view', 'huvela.self.use',
] as const;

/** Nine in the morning in São Paulo on a story day. */
const morningOf = (day: LocalDate): Instant => Instant.fromLocal(day, LocalTime.of(9, 0), TimeZone.parse('America/Sao_Paulo'), 'compatible');

interface Ended {
  readonly key: string;
  readonly relationshipKey: string;
  readonly modality: TerminationModality;
  readonly initiator: TerminationInitiator;
  readonly reasonCode: string;
  readonly regime: Regime;
  /** The day notice was given. */
  readonly givenOn: LocalDate;
}

/**
 * A case for an ending the people area applied itself (its story predates the case): planned with
 * the dates the story gives, communicated on the day notice was given, its Journey opened.
 */
async function adoptEnded(ctx: CommandContext, story: DemoStory, input: Ended): Promise<CaseRow> {
  const relationship = story.relationship(input.relationshipKey);
  const target: Relationship = { relationshipId: relationship.id, personId: relationship.personId, legalEntityId: relationship.legalEntityId, start: relationship.start, kind: relationship.kind };
  let row = await insertCase(ctx, {
    id: story.id(`journeys:offboarding-${input.key}`),
    relationship: target,
    initiator: input.initiator,
    modality: input.modality,
    reasonCode: input.reasonCode,
    regime: input.regime,
    state: 'planning',
    proposedLastDay: relationship.end,
    justification: null,
    requestedByPersonId: null,
  });
  const givenAt = morningOf(input.givenOn);
  const notice = await writeNotice(ctx, row, { givenAt, communicated: true, regime: input.regime, requestedLastDay: relationship.end, reducedHoursOption: null });
  const communication = await writeCommunication(ctx, row, { communicatedAt: givenAt, mode: 'in_person', acknowledgement: 'acceptance' });
  let journeyId: Id | null = null;
  try {
    journeyId = (await startJourney(ctx, {
      id: story.id(`journeys:offboarding-journey-${input.key}`),
      kind: 'offboarding',
      relationshipId: relationship.id,
      trigger: { kind: 'offboarding_case', ref: row.id },
      referenceDates: referenceDatesOf(notice, input.givenOn),
    })).journeyId;
  }
  catch (error) {
    if (!HuvelaError.is(error, 'domain_rule_violated')) throw error;
  }
  row = await updateCase(ctx, row, {
    state: 'communicated',
    disclosed: true,
    noticeRevision: notice.revision,
    movementId: story.id(`relationships-chains:termination:${relationship.key}`),
    journeyId,
    communicatedAt: givenAt,
  });
  await recordAuditEvent(ctx, {
    action: 'journeys.offboarding.communicated',
    subject: auditSubject(row),
    changes: [
      { table: journeysCommunication, id: communication.id, fields: [journeysCommunication.communicatedAt, journeysCommunication.mode, journeysCommunication.acknowledgement] },
      { table: journeysOffboardingCase, id: row.id, fields: [{ column: journeysOffboardingCase.state, from: 'planning', to: 'communicated' }] },
    ],
  });
  await computeAssessment(ctx, row);
  return findCase(ctx, row.id, { lock: true });
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const hr = await asPersona(ctx, { story, persona: 'administrator', permissions: [...PERMISSIONS] }, async as => as);
    if (!hr) return;

    // The resignation ending in 12 days: notice given 18 days ago, worked.
    const leaving = story.relationship(story.cases.futureTermination);
    if (leaving.end) {
      const resignation = await adoptEnded(hr, story, {
        key: 'resignation',
        relationshipKey: story.cases.futureTermination,
        modality: 'resignation',
        initiator: 'worker',
        reasonCode: 'resignation',
        regime: 'worked',
        givenOn: LocalDate.addDays(leaving.end, -30),
      });
      const manager = leaving.managerId ? story.relationships.find(item => item.id === leaving.managerId)?.personId ?? null : null;
      await saveHandover(hr, {
        caseId: resignation.id,
        items: [
          { topic: 'Agenda de integrações de novos colaboradores', description: 'Calendário do trimestre e contatos dos instrutores.', successorPersonId: manager, state: 'done' },
          { topic: 'Arquivo de documentos de admissão', description: 'Pastas do segundo semestre conferidas e digitalizadas.', state: 'done' },
          { topic: 'Controle de crachás provisórios', description: 'Planilha de empréstimos e devoluções.', successorPersonId: manager, state: 'agreed', dueOn: LocalDate.addDays(leaving.end, -5) },
          { topic: 'Pedidos de uniforme em aberto', state: 'open', dueOn: LocalDate.addDays(leaving.end, -2) },
        ],
      }, { expectedVersion: resignation.version });
      await offerExitConversation(hr, { caseId: resignation.id, scheduledOn: LocalDate.addDays(story.anchor, 5) });
    }

    // The sales representative dismissed five months ago, notice paid in lieu.
    const dismissed = story.relationship(story.cases.terminated);
    if (dismissed.end) {
      const row = await adoptEnded(hr, story, {
        key: 'dismissal',
        relationshipKey: story.cases.terminated,
        modality: 'dismissal',
        initiator: 'line_manager',
        reasonCode: 'dismissal_without_cause',
        regime: 'in_lieu',
        givenOn: dismissed.end,
      });
      // Pack Blocks can add mandatory steps whose evidence the historical story does not seed.
      if (await openStatutoryItems(hr, row) === 0) await closeCase(hr, row);
    }

    // The undisclosed dismissal in Curitiba, asked for by the logistics manager.
    const curitiba = story.relationship(story.cases.undisclosedDismissal);
    const opened = await openOwnCase(hr, {
      id: story.id('journeys:offboarding-undisclosed'),
      relationshipId: curitiba.id,
      modality: 'dismissal',
      initiator: 'line_manager',
      reasonCode: 'dismissal_without_cause',
      regime: 'in_lieu',
      proposedLastDay: LocalDate.addDays(story.anchor, 10),
      justification: 'Reestruturação dos turnos do armazém: a posição do turno da manhã deixa de existir.',
    });
    const manager = curitiba.managerId ? story.relationships.find(item => item.id === curitiba.managerId)?.personId ?? null : null;
    if (manager) await addMember(hr, opened, { userId: null, personId: manager }, { notify: true });
    await planOffboarding(hr, { caseId: opened.id, givenAt: morningOf(LocalDate.addDays(story.anchor, 10)) }, { expectedVersion: (await findCase(hr, opened.id)).version });
    const assessed = await computeAssessment(hr, await findCase(hr, opened.id, { lock: true }));
    const representation = assessed.findings.find(finding => finding.source === 'journeys.representation' && finding.outcome === 'unknown');
    if (representation) {
      await attest(hr, { caseId: opened.id, source: representation.source, code: representation.code, statement: 'Sem mandato na CIPA nem cargo sindical; conferido com o sindicato fora do Huvela.' }, { expectedVersion: assessed.version });
    }
  },
};
