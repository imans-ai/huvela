/**
 * What the `formalities` group registers at boot, from its composition file: its subject kind, the
 * reactions that re-list an absence's Formalities after any write to the absence or its cases, and
 * its Agenda Source. Other areas register completers with `registerFormalityCompleter` from their
 * own composition files.
 */
import { registerAgendaSource } from '../../../kernel/agenda';
import type { CommandContext } from '../../../kernel/http';
import { type Id, subjectKinds } from '../../../kernel/ids';
import { type OutboxEvent, subscribe } from '../../../kernel/outbox';
import { absenceCancelled, absenceChanged, absenceCorrected, absenceRecorded, absenceReturnRecorded } from '../absences/events';
import { benefitCaseUpdated, returnCaseOpened } from '../leaves/events';
import { formalitiesAgendaSource } from './agenda';
import { formalityKind } from './kinds';
import { syncAbsenceFormalities } from './sync';

async function resync(ctx: CommandContext, event: OutboxEvent<{ absenceId: Id }>): Promise<void> {
  await syncAbsenceFormalities(ctx, event.data.absenceId);
}

export function registerTimeOffFormalities(): void {
  subjectKinds.register(formalityKind, 'time-off');
  const subscriber = { name: 'time-off.formalitiesSync', handle: resync };
  subscribe(absenceRecorded, subscriber);
  subscribe(absenceChanged, subscriber);
  subscribe(absenceCorrected, subscriber);
  subscribe(absenceCancelled, subscriber);
  subscribe(absenceReturnRecorded, subscriber);
  subscribe(benefitCaseUpdated, subscriber);
  subscribe(returnCaseOpened, subscriber);
  registerAgendaSource(formalitiesAgendaSource);
}
