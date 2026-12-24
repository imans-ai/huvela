/**
 * What the `leaves` group registers at boot, from its composition file: its subject kinds, how the
 * derived rules reach the certificate capability (no derived rule: only a Grant with
 * `health_clinical` opens a file), the documents kernel's subject authorizer of certificate files,
 * the neutral notification type, the due-work handlers, the reaction that keeps a sickness's
 * Benefit Case and segments in line with every write to the absence, and the one that moves the
 * retention clock of its certificates. The packs' implementations
 * of the group's ports and their datasets are registered by the composition file, which may import
 * the packs.
 */
import { registerCapability } from '../../../kernel/access';
import { registerSubjectAuthorizer } from '../../../kernel/documents';
import type { CommandContext } from '../../../kernel/http';
import { type Id, subjectKinds } from '../../../kernel/ids';
import { registerNotificationType } from '../../../kernel/notifications';
import { type OutboxEvent, subscribe } from '../../../kernel/outbox';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { absenceCancelled, absenceChanged, absenceCorrected, absenceRecorded, absenceReturnRecorded } from '../absences/events';
import { findAbsence } from '../absences/rows';
import { certificateFileDecision } from './certificates';
import { isSickness, leaveContext } from './core';
import { CERTIFICATES, benefitCaseKind, certificateKind, clinicalRecordKind, parentalLeaveKind, protectionFactKind, returnCaseKind } from './kinds';
import { leaveUpdateType } from './notices';
import { certificateRetentionWork, onCertificateRetention, syncCertificateRetention } from './retention';
import { syncSicknessCase } from './sickness';
import { benefitRequestDueWork, expectedReturnWork, onBenefitRequestDue, onExpectedReturn } from './work';

/** Brings a sickness absence's case in line after any write to it; a no-op for other absences. Idempotent. */
async function syncLeave(ctx: CommandContext, event: OutboxEvent<{ absenceId: Id }>): Promise<void> {
  const absence = await findAbsence(ctx, event.data.absenceId).catch(() => null);
  if (!absence || !isSickness(absence.category)) return;
  await syncSicknessCase(ctx, await leaveContext(ctx, absence.id, { lock: true, open: false }));
}

/** Moves the retention clock of the absence's certificates after any write to it (`./retention.ts`). Idempotent. */
async function syncRetention(ctx: CommandContext, event: OutboxEvent<{ absenceId: Id }>): Promise<void> {
  await syncCertificateRetention(ctx, event.data.absenceId);
}

export function registerTimeOffLeaves(): void {
  subjectKinds.register(certificateKind, 'time-off');
  subjectKinds.register(clinicalRecordKind, 'time-off');
  subjectKinds.register(benefitCaseKind, 'time-off');
  subjectKinds.register(returnCaseKind, 'time-off');
  subjectKinds.register(parentalLeaveKind, 'time-off');
  subjectKinds.register(protectionFactKind, 'time-off');
  registerCapability(CERTIFICATES, { owner: 'time-off', self: 'none', manager: 'none' });
  registerSubjectAuthorizer(certificateKind, certificateFileDecision);
  registerNotificationType(leaveUpdateType);
  registerWorkHandler(benefitRequestDueWork, onBenefitRequestDue);
  registerWorkHandler(expectedReturnWork, onExpectedReturn);
  registerWorkHandler(certificateRetentionWork, onCertificateRetention);
  const subscriber = { name: 'time-off.leavesSync', handle: syncLeave };
  subscribe(absenceRecorded, subscriber);
  subscribe(absenceChanged, subscriber);
  subscribe(absenceCorrected, subscriber);
  subscribe(absenceReturnRecorded, subscriber);
  const retention = { name: 'time-off.certificateRetention', handle: syncRetention };
  subscribe(absenceRecorded, retention);
  subscribe(absenceChanged, retention);
  subscribe(absenceCorrected, retention);
  subscribe(absenceCancelled, retention);
  subscribe(absenceReturnRecorded, retention);
}
