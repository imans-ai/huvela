/**
 * Operation group `adjustments`'s part of the `pay` area's demo: one
 * Collective Adjustment applied for the Manaus plant's agreement.
 *
 * The plant's metalworkers' CCT of the Polo Aramiri for the previous period (the `rules` demo; every
 * name fictional), confirmed "applies" at the plant, gains its readjustment clauses, approved now
 * with effect from the start of its term, so they retroact: 5.5% on the base pay of the data-base's
 * eve, the earlier spontaneous raises offset, and a share per month of hire for people hired after
 * the previous data-base. (Its renewal is still "uncertain" at the plant while a lawyer looks at
 * it, so nobody is covered by it yet.) The adjustment is planned, previewed and applied through the
 * group's own commands, its decision taken the way the demo takes every decision (no Approval Case:
 * the batch is applied as its case would apply it), so the plant's hourly pay shows the rebuilt
 * intervals and the batch.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { LocalDate } from '../../../kernel/time';
import { addClause, approveClauseVersion, listAgreements } from '../../../kernel/rules';
import { applyWithoutCase, excludeRowsLeftForReview, planCollectiveAdjustment, previewCollectiveAdjustment } from './adjustments';
import { readjustmentOffsetsPriorRaises, readjustmentProportionality, readjustmentRate } from './ports';

const RATE = '0.055';

/** The share of the readjustment for each month of hire after the previous data-base: one twelfth per month worked before the data-base. */
function shares(dataBase: LocalDate) {
  const month = Number(dataBase.slice(5, 7));
  return {
    rows: Array.from({ length: 12 }, (_, index) => {
      const hireMonth = index + 1;
      const worked = 12 - ((hireMonth - month + 12) % 12);
      return { qualifiers: { hire_month: hireMonth }, value: (Math.round((worked / 12) * 10_000) / 10_000).toFixed(4) };
    }),
  };
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const plant = story.establishment('establishment:manaus').id;
    const all = (await listAgreements(ctx, {})).agreements;
    const earlier = all.find(item => item.principalId === null && item.status === 'expired' && item.scope.some(line => line.establishmentId === plant) && all.some(other => other.predecessorId === item.id));
    if (!earlier) return;
    const dataBase = earlier.validFrom;
    let detail = await addClause(ctx, {
      agreementId: earlier.id,
      number: 'Cláusula 4ª',
      title: 'Reajuste salarial',
      parameterKey: readjustmentRate.key,
      value: RATE,
      effectFrom: dataBase,
      text: 'Os salários vigentes na véspera da data-base serão reajustados em 5,5% a partir da data-base. Texto fictício de demonstração.',
    });
    const companions = [
      { number: 'Cláusula 4ª, §1º', title: 'Compensação', parameterKey: readjustmentOffsetsPriorRaises.key, value: true, text: 'Serão compensados os aumentos espontâneos concedidos desde a data-base anterior. Texto fictício de demonstração.' },
      { number: 'Cláusula 4ª, §2º', title: 'Admitidos após a data-base', parameterKey: readjustmentProportionality.key, value: shares(dataBase), text: 'Os admitidos após a data-base anterior receberão um doze avos do reajuste por mês trabalhado. Texto fictício de demonstração.' },
    ] as const;
    for (const companion of companions) detail = await addClause(ctx, { agreementId: earlier.id, ...companion, value: companion.value as never, effectFrom: dataBase });
    for (const clause of detail.clauses.filter(item => item.draft !== null)) detail = await approveClauseVersion(ctx, { versionId: clause.draft!.id });
    const clauseVersionId = detail.clauses.find(clause => clause.number === 'Cláusula 4ª')!.versions[0]!.id;

    const legalEntityId = earlier.scope.find(line => line.establishmentId === plant)!.legalEntityId;
    const planned = await planCollectiveAdjustment(ctx, { id: story.id('pay-adjustments:manaus'), agreementId: earlier.id, clauseVersionId, legalEntityId });
    const note = 'Revisão manual do RH: tratado fora do reajuste coletivo.';
    await excludeRowsLeftForReview(ctx, { adjustmentId: planned.id, note });
    await previewCollectiveAdjustment(ctx, { adjustmentId: planned.id });
    // A row the preview refused (a floor, a stale basis) is excluded too, and the plan previewed again.
    if (await excludeRowsLeftForReview(ctx, { adjustmentId: planned.id, note }) > 0) await previewCollectiveAdjustment(ctx, { adjustmentId: planned.id });
    await applyWithoutCase(ctx, planned.id);
  },
};
