/**
 * Operation group `movements/history`'s part of the `people` area's demo: the History tab of the
 * marketing coordinator (hired five years ago, promoted fourteen months ago by the engine's part)
 * gets something on every one of its six fact lanes:
 *
 * - her first contract terms, loaded by the import of the previous system's records (an Import Run
 *   as the origin of the opening period) instead of her hire;
 * - four years ago, a first change of her weekly hours, so her Movements fall on five dates for the
 *   Person Record's "as of" scrubber;
 * - three years ago, a transfer to hybrid work with her cost split between Comercial and
 *   Administração, and in the same week a change of her weekly hours: two Movements that overlap;
 * - two years ago, a reporting change that named the wrong manager, and its Correction Movement;
 * - a reduction of hours three weeks ahead, applied and then cancelled (shown with the HR toggle).
 *
 * The pay change of that week waits for the `pay` area's base pay fact group: without it no pay
 * change can be recorded. Movements are written through the Movement core as their approved case
 * would write them, like the engine's part; ids come from story keys, typed text is Brazilian
 * Portuguese.
 */
import type { DemoStory } from '../../../../demo';
import type { CommandContext } from '../../../../kernel/http';
import { LocalDate } from '../../../../kernel/time';
import { contractTermsTimeline } from '../../relationships/core/timelines';
import { applyCorrection } from '../engine/apply';
import { applied, draft } from '../engine/demo';
import { cancelApplied } from '../engine/engine';
import { findMovement, subjectOf, updateMovement } from '../engine/rows';

const hours = (weeklyHours: string) => ({ contract_terms: { contractType: 'indefinite', weeklyHours } });

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const camila = story.relationships.find(item => item.key === 'relationship:marketing-coordinator');
    if (!camila) return;
    const id = (name: string) => story.id(`movements-history:${name}`);
    const relationship = (slug: string) => story.relationships.find(item => item.key === `relationship:${slug}`);
    const costCentre = (key: string) => story.costCentres.find(item => item.key === key);

    // The opening contract terms came from the previous system, through an Import Run.
    const opening = await contractTermsTimeline.at(ctx, { subjectId: camila.id, date: camila.start });
    if (opening.state === 'known') {
      await contractTermsTimeline.change(ctx, {
        subjectId: camila.id,
        from: camila.start,
        value: opening.value as never,
        reason: 'Histórico importado do sistema anterior',
        origin: { importRunId: id('opening-import') },
      });
    }

    // Four years ago, a first change of her weekly hours: with the promotion, the transfer week,
    // the reporting change and the cancelled reduction, her record has Movements on five dates.
    await applied(ctx, { id: id('first-hours'), relationship: camila, type: 'contract_change', reasonCode: 'adjustment', effectiveDate: story.date({ years: -4 }), changes: hours('42') });

    // The week of the overlap: a transfer to hybrid work with a split cost, and new weekly hours.
    const week = story.date({ years: -3, days: 10 });
    const commercial = costCentre('cost-centre:commercial');
    const administration = costCentre('cost-centre:administration');
    await applied(ctx, {
      id: id('hybrid-transfer'),
      relationship: camila,
      type: 'transfer',
      reasonCode: 'lateral',
      effectiveDate: week,
      changes: {
        work_setting: { establishmentId: camila.establishmentId, workLocationId: camila.workLocationId, arrangement: 'hybrid' },
        ...(commercial && administration
          ? { cost_allocation: { shares: [{ costCentreId: commercial.id, share: '0.7' }, { costCentreId: administration.id, share: '0.3' }] } }
          : {}),
      },
    });
    await applied(ctx, { id: id('hours-in-transfer-week'), relationship: camila, type: 'contract_change', reasonCode: 'adjustment', effectiveDate: LocalDate.addDays(week, 2), changes: hours('40') });

    // A reporting change that named the wrong manager, and its Correction.
    const wrong = relationship('sales-manager');
    const right = relationship('commercial-director');
    if (wrong && right) {
      const line = (managerRelationshipId: typeof wrong.id) => ({ reporting_line: { mode: 'explicit', managerRelationshipId, dottedLineIds: [] } });
      const recorded = await applied(ctx, { id: id('reporting-change'), relationship: camila, type: 'reporting_change', reasonCode: 'reorganization', effectiveDate: story.date({ years: -2 }), changes: line(wrong.id) });
      if (recorded) {
        const correction = await draft(ctx, { id: id('reporting-correction'), relationship: camila, type: 'reporting_change', reasonCode: 'reorganization', effectiveDate: recorded.effectiveDate, changes: line(right.id) });
        if (correction) {
          const { subject } = await subjectOf(ctx, camila.id);
          const pointing = await updateMovement(ctx, correction, { correctsMovementId: recorded.id });
          await applyCorrection(ctx, await findMovement(ctx, pointing.id), subject);
        }
      }
    }

    // A reduction of hours ahead, applied and cancelled before it took effect.
    const ahead = await applied(ctx, { id: id('cancelled-hours'), relationship: camila, type: 'contract_change', reasonCode: 'adjustment', effectiveDate: story.date({ days: 21 }), changes: hours('30') });
    if (ahead) {
      const { subject } = await subjectOf(ctx, camila.id);
      await cancelApplied(ctx, ahead, subject, 'A redução de jornada foi desfeita a pedido da colaboradora');
    }
  },
};
