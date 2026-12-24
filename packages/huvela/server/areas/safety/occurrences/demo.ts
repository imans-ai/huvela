/**
 * Operation group `occurrences`'s part of the `safety` area's demo: `null`, or `{ seed(ctx, story)
 * }` adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona } from '../../../demo';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { completeAction, openAction, verifyAction } from '../actions';
import { closeOccurrence, concludeInvestigation, decideReportability, draftAccidentReport, handOver, markReady, openInvestigation, recordReceipt, reportOccurrence, triage } from './index';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(loader, story) {
    const site = story.establishments.find(row => row.key === 'establishment:manaus');
    const on = LocalDate.addDays(story.anchor, -1);
    const worker = site && story.relationships.find(row => row.establishmentId === site.id && !row.draft && row.start <= on && (!row.end || row.end >= on));
    if (!site || !worker) return;
    // The exposure seed grants this persona the Safety Professional profile for Indústria.
    const ctx = await asPersona(loader, { story, persona: 'administrator', permissions: ['huvela.self.use', 'huvela.safety.occurrences_manage', 'huvela.safety.actions_manage', 'huvela.safety.accident_reports_decide', 'huvela.health_occupational.read'] }, async as => as);
    if (!ctx) return;
    const { id } = await reportOccurrence(ctx, { establishmentId: site.id, reportedAs: 'near_miss', on, account: 'Uma caixa escorregou da prateleira. Ninguém se machucou.', measures: 'O corredor foi isolado.' });
    await triage(ctx, { id, kind: 'near_miss', consequence: 'none', potentialSeverity: 'high' });
    await openInvestigation(ctx, { id, team: [worker.personId] });
    const investigation = await concludeInvestigation(ctx, { id, timeline: [{ on, fact: 'Uma caixa caiu no corredor de circulação.' }], causes: [{ level: 'underlying', barrier: 'engineering', factor: 'equipment_design', text: 'A prateleira não tinha uma barreira de retenção.' }], conclusion: 'A armazenagem precisava de contenção física.', measures: 'Instalar contenção e rever o fluxo de armazenagem.' });
    for (const controlLevel of ['engineering', 'administrative'] as const) {
      const action = await openAction(ctx, { establishmentId: site.id, ownerPersonId: worker.personId, dueOn: story.anchor, controlLevel, origin: { kind: 'investigation', ref: investigation.id } });
      await completeAction(ctx, { id: action.id });
      await verifyAction(ctx, { id: action.id, result: 'effective' });
    }
    await closeOccurrence(ctx, { id });
    const zone = TimeZone.parse('America/Manaus');
    const accidentOn = LocalDate.addDays(story.anchor, -14);
    if (worker.start > accidentOn) return;
    const accident = await reportOccurrence(ctx, { establishmentId: site.id, reportedAs: 'hurt', on: accidentOn, occurredAt: Instant.startOfDay(accidentOn, zone), account: 'Uma peça deslizou durante a movimentação e atingiu a mão da pessoa operadora.' });
    await triage(ctx, { id: accident.id, kind: 'accident', consequence: 'lost_time', potentialSeverity: 'high', parties: [{ relationshipId: worker.id, injured: true, role: 'worker' }] });
    const scope = { occurrenceId: accident.id, relationshipId: worker.id };
    await decideReportability(ctx, { ...scope, decision: 'reportable', basis: 'work_accident' });
    const initial = await draftAccidentReport(ctx, { ...scope, kind: 'initial' });
    await markReady(ctx, { id: initial.id });
    await handOver(ctx, { id: initial.id, packageReference: 'DEMO-CAT-01' });
    await recordReceipt(ctx, { id: initial.id, receipt: 'DEMO-CAT-RECIBO-01' });
    await draftAccidentReport(ctx, { ...scope, kind: 'reopening', at: Instant.startOfDay(on, zone) });
  },
};
