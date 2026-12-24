/**
 * The `payroll` area's share of the Grupo Taruvel demo of Payroll Runs, seeded through the area's
 * own commands, as one part because each run walks through every group:
 *
 * - Processors: "Contábil Aroeira", a fictional accounting office, engaged by Taruvel Indústria and
 *   Taruvel Logística, with its Processor Codes; an earlier office of Indústria, ended, with its
 *   codes kept; Taruvel Europa with its own office.
 * - Taruvel Indústria, last month: a regular run handed off: inputs collected, submitted, approved
 *   (the approval recorded as given before the story starts, its Period Lock taken), package
 *   rendered and sent to the office.
 * - Taruvel Indústria, this month: a regular run open, with inputs collected, an award entered as an
 *   exception (its classification is still proposed, so a finding that cannot be waived shows) and
 *   a bonus valued as a rate of base pay.
 *
 * Nothing is transmitted. The starter Pay Elements and their classifications are the `pay` area's
 * demo part, which runs first.
 */
import type { DemoStory } from '../../../demo';
import { cancelCase } from '../../../kernel/approvals';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { elementByCode, payElements, paySchedules } from '../../pay';
import { engagements, saveEngagement, saveProcessorCodes } from '../engagements/engagements';
import { writeEntry } from '../inputs/entries';
import { latestSet, setContent } from '../inputs/collect';
import { recordDispatch } from '../handoff/dispatch';
import { packagesOf, renderPackage } from '../handoff/package';
import { evaluateFindings, writeWaiver } from '../findings/findings';
import { approveRevision } from './approval';
import { openRun, refreshInputs, submitRun } from './runs';
import { findRun } from './store';

const OFFICE = 'Contábil Aroeira';

async function scheduleOf(ctx: CommandContext, legalEntityId: Id): Promise<Id | null> {
  const schedules = await paySchedules(ctx, { legalEntityId });
  return (schedules.find(item => item.isDefault) ?? schedules[0])?.id ?? null;
}

async function engage(ctx: CommandContext, story: DemoStory): Promise<void> {
  const industria = story.legalEntity('legal-entity:taruvel-industria');
  const logistica = story.legalEntity('legal-entity:taruvel-logistica');
  const europa = story.legalEntity('legal-entity:taruvel-europa');
  const earlier = await saveEngagement(ctx, {
    legalEntityId: industria.id,
    kind: 'external',
    processorName: 'Escritório Pinheiral',
    validFrom: story.date({ years: -4 }),
    validUntil: story.date({ years: -2, days: -1 }),
    note: 'Contrato encerrado; códigos mantidos para o histórico.',
  });
  const current = await saveEngagement(ctx, { legalEntityId: industria.id, kind: 'external', processorName: OFFICE, validFrom: story.date({ years: -2 }), note: 'Folha mensal, 13º, férias e rescisões.' });
  const second = await saveEngagement(ctx, { legalEntityId: logistica.id, kind: 'external', processorName: OFFICE, validFrom: story.date({ years: -2 }) });
  await saveEngagement(ctx, { legalEntityId: europa.id, kind: 'external', processorName: 'Gabinete Sobreiro', validFrom: story.date({ years: -1 }), note: 'Processamento salarial mensal.' });
  const elements = await payElements(ctx, {});
  const codes = elements.map((element, index) => ({ elementId: element.id, code: String(1000 + index * 5) }));
  await saveProcessorCodes(ctx, { engagementId: earlier.id, validFrom: story.date({ years: -4 }), codes: codes.map(item => ({ ...item, code: `P${item.code}` })) });
  await saveProcessorCodes(ctx, { engagementId: current.id, validFrom: story.date({ years: -2 }), codes });
  await saveProcessorCodes(ctx, { engagementId: second.id, validFrom: story.date({ years: -2 }), codes });
  for (const row of await engagements(ctx, { legalEntityId: europa.id })) {
    await saveProcessorCodes(ctx, { engagementId: row.id, validFrom: story.date({ years: -1 }), codes });
  }
}

/** Opens, collects, submits and approves a run, then renders and sends its package (the `results` part hands off one more). */
export async function handedOffRun(ctx: CommandContext, story: DemoStory, input: { key: string; legalEntityId: Id; periodDate: LocalDate }): Promise<void> {
  const schedule = await scheduleOf(ctx, input.legalEntityId);
  if (!schedule) return;
  const run = await openRun(ctx, { legalEntityId: input.legalEntityId, payScheduleId: schedule, periodDate: input.periodDate, runKind: 'regular', id: story.id(`payroll:run:${input.key}`) });
  await refreshInputs(ctx, { runId: run.id });
  // Last month's run was prepared on time: the findings its age raises now (after the cut-off, a
  // hire inside the period) were waived then. One that cannot be waived leaves the run open.
  const opened = await findRun(ctx, run.id);
  const findings = await evaluateFindings(ctx, opened, await latestSet(ctx, run.id, ['working']));
  for (const finding of findings.filter(item => item.blocking && item.waivable)) {
    await writeWaiver(ctx, { runId: run.id, findingKey: finding.key, reason: 'Conferido com o escritório antes do fechamento.' }, { authorise: false });
  }
  if (findings.some(item => item.blocking && !item.waivable)) return;
  const submitted = await submitRun(ctx, { runId: run.id }, { expectedVersion: run.version });
  await approveRevision(ctx, run.id, { soleAuthority: false });
  if (submitted.approvalCaseId) await cancelCase(ctx, { caseId: submitted.approvalCaseId, reason: 'Aprovação registrada antes do início da história.' });
  for (const pkg of await packagesOf(ctx, run.id)) await renderPackage(ctx, pkg.id);
  await recordDispatch(ctx, { runId: run.id, channel: 'read_link', recipient: OFFICE, note: 'Pacote disponibilizado ao escritório.' });
}

async function openCurrentRun(ctx: CommandContext, story: DemoStory): Promise<void> {
  const industria = story.legalEntity('legal-entity:taruvel-industria');
  const schedule = await scheduleOf(ctx, industria.id);
  if (!schedule) return;
  const run = await openRun(ctx, { legalEntityId: industria.id, payScheduleId: schedule, periodDate: story.anchor, runKind: 'regular', id: story.id('payroll:run:industria:current') });
  await refreshInputs(ctx, { runId: run.id });
  const working = await latestSet(ctx, run.id, ['working']);
  if (!working) return;
  // Two people paid by the month (a rate of base pay needs a monthly base), in a stable order.
  const monthly = [...new Set((await setContent(ctx, working.id)).facts
    .filter(fact => fact.factType === 'pay.base_segment' && fact.detail.rateUnit === 'monthly')
    .map(fact => fact.relationshipId))].sort();
  const award = await elementByCode(ctx, 'award');
  const bonus = await elementByCode(ctx, 'bonus');
  const [firstId, secondId] = monthly;
  const first = firstId ? { relationshipId: firstId } : null;
  const second = secondId ? { relationshipId: secondId } : null;
  if (award && first) await writeEntry(ctx, { runId: run.id, relationshipId: first.relationshipId, elementId: award.id, amount: '350.00', note: 'Prêmio por meta de produção atingida no trimestre.' }, { authorise: false });
  if (bonus && second) await writeEntry(ctx, { runId: run.id, relationshipId: second.relationshipId, elementId: bonus.id, calculation: { kind: 'rate_of_base', rate: '0.10' }, note: 'Gratificação de 10% pela cobertura de férias da supervisão.' }, { authorise: false });
  await refreshInputs(ctx, { runId: run.id });
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    await engage(ctx, story);
    const industria = story.legalEntity('legal-entity:taruvel-industria');
    await handedOffRun(ctx, story, { key: 'industria:previous', legalEntityId: industria.id, periodDate: story.date({ months: -1 }) });
    await openCurrentRun(ctx, story);
    const { month } = LocalDate.parts(story.anchor);
    const schedule = await scheduleOf(ctx, industria.id);
    if (schedule && month >= 2) {
      const runKind = month === 12 ? 'thirteenth_second' : 'thirteenth_first';
      const run = await openRun(ctx, { legalEntityId: industria.id, payScheduleId: schedule, periodDate: story.anchor,
        runKind, id: story.id(`payroll:run:${runKind}`),
      });
      await refreshInputs(ctx, { runId: run.id });
    }
  },
};
