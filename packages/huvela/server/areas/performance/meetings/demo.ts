/**
 * Operation group `meetings`'s part of the `performance` area's demo, written through the entry
 * point by the personas who take part, each step on its own day before the anchor:
 *
 * - The manager persona and the employee persona: a biweekly series with Meetings held six and two
 *   weeks ago and one skipped between them, the next one planned today by the cadence with an agenda
 *   both added to, Shared Notes, an action item done and one open, and the manager's Author Note
 *   ("Perguntar sobre a certificação de empilhadeira").
 * - The manager persona and a plant operator without a user account: a monthly series whose
 *   Meeting the manager recorded ("not seen by" the operator).
 * - The HR generalist and the payroll analyst: a peer series proposed and accepted, one Meeting held.
 * - The maintenance coordinator and a maintenance technician: a series opened two months ago that
 *   ended 25 days ago when the Acting Manager took over the unit (the reaction to the change of
 *   reporting line, as of that day), with the coordinator's handover note and the technician's
 *   open action item carried to the series with the Acting Manager. Neither coordinator nor
 *   technician is a persona who signs in, so their Meetings and note are written by the group's own
 *   writers, audited like any other write.
 *
 * Author Notes exist only for the manager persona; the administrator persona sees none.
 */
import { type DemoSeed, type DemoStory, type PersonaCode, asPersona, at } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { performanceDefaults, savePerformanceSettings } from '../settings-store';
import { PERFORMANCE_PARTICIPATE } from '../templates/common';
import { planMeeting, recordPastMeeting, saveActionItem, saveAgendaItem, saveAuthorNote, saveSharedNotes, setMeetingState } from './meetings';
import { meeting, series } from './reads';
import { acceptSeries, insertHandoverNote, insertSeries, reconcileManagerSeries, startSeries } from './series';

type Step<T> = (as: CommandContext) => Promise<T>;

async function seed(ctx: CommandContext, story: DemoStory): Promise<void> {
  await savePerformanceSettings(ctx, { ...performanceDefaults, agendaTemplates: [
    { title: 'Acompanhamento quinzenal', topics: ['Como foi a última quinzena?', 'Quais obstáculos precisam de ajuda?', 'Combinar a próxima ação'] },
    { title: 'Conversa de desenvolvimento', topics: ['Revisar as ações de desenvolvimento', 'Escolher uma oportunidade de prática', 'Combinar o próximo acompanhamento'] },
  ] });
  const as = <T>(persona: PersonaCode, day: number, step: Step<T>) => at(ctx, story.date({ days: day }), past =>
    asPersona(past, { story, persona, permissions: [PERFORMANCE_PARTICIPATE] }, step));
  const relationship = (key: string) => story.relationship(`relationship:${key}`);

  await as('administrator', -7, async (actor) => {
    const started = await startSeries(actor, { kind: 'manager_report', relationshipId: story.persona('hr_generalist').relationshipId, cadence: 'biweekly' });
    const planned = await planMeeting(actor, { seriesId: started.id, on: story.date({ days: -7 }) });
    await saveAgendaItem(actor, { meetingId: planned.id, text: 'Retorno sobre a oficina de integração' });
    const saved = await saveSharedNotes(actor, { meetingId: planned.id, notes: 'Vamos testar o novo roteiro com a próxima turma e recolher as dúvidas no fim.' });
    await setMeetingState(actor, { meetingId: planned.id, state: 'held' }, { expectedVersion: saved.version });
  });

  // The manager persona and the employee persona.
  const main = await as('manager', -42, async (actor) => {
    const started = await startSeries(actor, { kind: 'manager_report', relationshipId: story.persona('employee').relationshipId, cadence: 'biweekly' });
    const first = await planMeeting(actor, { seriesId: started.id, on: story.date({ days: -42 }) });
    await saveAgendaItem(actor, { meetingId: first.id, text: 'Como foram as primeiras semanas no turno do dia' });
    return { seriesId: started.id, firstId: first.id };
  });
  if (main) {
    const first = await as('employee', -42, async (actor) => {
      await saveAgendaItem(actor, { meetingId: main.firstId, text: 'Quero fazer o curso de operador de empilhadeira' });
      const opened = await meeting(actor, { meetingId: main.firstId });
      return saveSharedNotes(actor, { meetingId: main.firstId, notes: 'Combinamos acompanhar a adaptação ao turno e ver as datas do curso de empilhadeira.' }, { expectedVersion: opened.version });
    });
    const second = first ? await as('manager', -42, actor => setMeetingState(actor, { meetingId: main.firstId, state: 'held' }, { expectedVersion: first.version })) : null;
    await as('manager', -41, actor => saveActionItem(actor, { seriesId: main.seriesId, text: 'Rever a escala do turno da noite', ownerPersonId: story.persona('manager').personId, dueOn: story.date({ days: -30 }) }));
    await as('employee', -41, actor => saveActionItem(actor, { seriesId: main.seriesId, text: 'Concluir o curso de operador de empilhadeira', ownerPersonId: story.persona('employee').personId, dueOn: story.date({ days: 10 }) }));
    if (second?.nextMeetingId) {
      const skippedId = second.nextMeetingId;
      await as('manager', -28, async (actor) => {
        const opened = await meeting(actor, { meetingId: skippedId });
        await setMeetingState(actor, { meetingId: skippedId, state: 'skipped' }, { expectedVersion: opened.version });
      });
    }
    const third = await as('manager', -15, actor => planMeeting(actor, { seriesId: main.seriesId, on: story.date({ days: -14 }) }));
    if (third) {
      await as('employee', -14, async (actor) => {
        await saveAgendaItem(actor, { meetingId: third.id, text: 'Datas do curso de empilhadeira' });
        const opened = await meeting(actor, { meetingId: third.id });
        await saveSharedNotes(actor, { meetingId: third.id, notes: 'O curso começa no dia 10. A troca de turno está mais tranquila.' }, { expectedVersion: opened.version });
      });
      await as('manager', -14, async (actor) => {
        await saveAuthorNote(actor, { meetingId: third.id, body: 'Perguntar sobre a certificação de empilhadeira.' });
        const items = (await series(actor, { seriesId: main.seriesId })).actionItems ?? [];
        const schedule = items.find(item => item.text.startsWith('Rever a escala'));
        if (schedule) await saveActionItem(actor, { seriesId: main.seriesId, itemId: schedule.id, state: 'done' }, { expectedVersion: schedule.version });
        const opened = await meeting(actor, { meetingId: third.id });
        const held = await setMeetingState(actor, { meetingId: third.id, state: 'held' }, { expectedVersion: opened.version });
        if (held.nextMeetingId) await saveAgendaItem(actor, { meetingId: held.nextMeetingId, text: 'Planejamento das férias de julho' });
        return held.nextMeetingId;
      });
      const upcoming = (await as('employee', -1, async actor => (await series(actor, { seriesId: main.seriesId })).meetings.find(entry => entry.state === 'planned')?.id ?? null));
      if (upcoming) await as('employee', -1, actor => saveAgendaItem(actor, { meetingId: upcoming, text: 'Retorno sobre o curso' }));
    }
  }

  // The manager persona and a plant operator without a user account.
  await as('manager', -20, async (actor) => {
    const started = await startSeries(actor, { kind: 'manager_report', relationshipId: relationship('operator-2').id, cadence: 'monthly' });
    const planned = await planMeeting(actor, { seriesId: started.id, on: story.date({ days: -20 }) });
    const saved = await saveSharedNotes(actor, { meetingId: planned.id, notes: 'Conversamos sobre a organização do posto e o uso dos novos EPIs.' });
    await setMeetingState(actor, { meetingId: planned.id, state: 'held' }, { expectedVersion: saved.version });
  });

  // A peer series between the HR generalist and the payroll analyst.
  const peer = await as('hr_generalist', -30, actor => startSeries(actor, { kind: 'peer', relationshipId: story.persona('payroll_analyst').relationshipId, cadence: 'monthly' }));
  if (peer) {
    await as('payroll_analyst', -29, actor => acceptSeries(actor, { seriesId: peer.id }, { expectedVersion: peer.version }));
    await as('payroll_analyst', -10, async (actor) => {
      const planned = await planMeeting(actor, { seriesId: peer.id, on: story.date({ days: -10 }) });
      await saveAgendaItem(actor, { meetingId: planned.id, text: 'Cruzar o calendário de férias com o fechamento da folha' });
      const saved = await saveSharedNotes(actor, { meetingId: planned.id, notes: 'Vamos montar uma planilha única de férias e fechamento.' });
      await setMeetingState(actor, { meetingId: planned.id, state: 'held' }, { expectedVersion: saved.version });
    });
  }

  // The maintenance coordinator's series with a technician, ended when the Acting Manager took over.
  const coordinator = relationship('maintenance-coordinator');
  const technician = relationship('maintenance-technician');
  const ended = await at(ctx, story.date({ days: -60 }), async (past) => {
    const opened = await insertSeries(past, {
      personAId: coordinator.personId,
      personBId: technician.personId,
      relationshipAId: coordinator.id,
      relationshipBId: technician.id,
      legalEntityId: technician.legalEntityId,
      kind: 'manager_report',
      cadence: 'monthly',
      active: true,
      startedOn: story.date({ days: -60 }),
    });
    await recordPastMeeting(past, opened, {
      on: story.date({ days: -60 }),
      notes: 'Revisamos o plano de manutenção preventiva das prensas.',
      item: { text: 'Atualizar o checklist de bloqueio e etiquetagem', ownerPersonId: technician.personId, dueOn: story.date({ days: 5 }) },
    });
    return opened;
  });
  await at(ctx, story.date({ days: -32 }), past => recordPastMeeting(past, ended, { on: story.date({ days: -32 }), notes: 'Combinamos a cobertura do turno da noite durante as férias.' }));
  await at(ctx, story.date({ days: -25 }), async (past) => {
    await reconcileManagerSeries(past, { relationshipIds: [technician.id], on: story.date({ days: -25 }) });
    await insertHandoverNote(past, ended, coordinator.personId, 'A Rosângela conduz o checklist de bloqueio e etiquetagem; vale manter a revisão mensal das prensas.');
  });
}

export const demo: Omit<DemoSeed, 'dependsOn'> = { seed };
