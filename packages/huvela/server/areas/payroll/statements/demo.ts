/**
 * Operation group `statements`'s part of the `payroll` area's demo, seeded through the group's own
 * commands after the `results` part:
 *
 * - Taruvel Indústria, last month: the payroll analyst publishes the accepted result's statements
 *   (the administrator publishes the analyst's own: nobody publishes their own pay), each a
 *   Document issued for its Person and opened from "My statements"; the employee persona asks a
 *   question that payroll answers, and the manager persona asks one still open; the payment is
 *   evidenced with a fictional bank remittance reference and the run is closed.
 *
 * Nothing is transmitted and no amount is shown. Personas act through `asPersona`, so their reads
 * and writes pass the same access rules as a signed-in user's.
 */
import { type DemoStory, asPersona } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { PAYROLL_PERSONA_PERMISSIONS, asPayroll } from '../results/demo';
import { findRun } from '../runs/store';
import { ASK, VIEW_OWN } from './kinds';
import { answerStatementQuestion, askStatementQuestion, closeRun, myStatements, publishStatements, recordPayment, runStatements, statementQuestions } from './statements';

/** Asks a question as a persona about their statement of the period, if they have one; returns its id. */
async function ask(ctx: CommandContext, story: DemoStory, persona: 'employee' | 'manager', periodKey: string, text: string): Promise<Id | null> {
  return asPersona(ctx, { story, persona, permissions: ['huvela.self.use', VIEW_OWN, ASK] }, async (as) => {
    const mine = (await myStatements(as, {})).statements.find(item => item.periodKey === periodKey && item.state === 'published');
    if (!mine) return null;
    return (await askStatementQuestion(as, { statementId: mine.id, text })).id;
  });
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const runId = story.id('payroll:run:industria:previous');
    const run = await findRun(ctx, runId).catch(() => null);
    if (run?.state !== 'result_accepted') return;
    const ready = await asPersona(ctx, { story, persona: 'payroll_analyst', permissions: PAYROLL_PERSONA_PERMISSIONS }, async as =>
      (await runStatements(as, { runId })).statements.filter(item => item.state === 'ready')) ?? [];
    const byRelationship = new Map(ready.map(item => [item.relationshipId, item.id]));
    await asPayroll(ctx, story, [...byRelationship.keys()], async (as, relationshipId) => {
      const statementId = byRelationship.get(relationshipId);
      if (statementId) await publishStatements(as, { runId, statementIds: [statementId] });
    });
    const answered = await ask(ctx, story, 'employee', run.periodKey, 'O adicional noturno das duas últimas semanas não aparece no holerite. Podem conferir?');
    if (answered) {
      await asPersona(ctx, { story, persona: 'payroll_analyst', permissions: PAYROLL_PERSONA_PERMISSIONS }, async (as) => {
        const question = (await statementQuestions(as, { state: 'open' })).find(item => item.id === answered);
        if (!question) return;
        await answerStatementQuestion(as, {
          questionId: question.id,
          answer: 'As horas noturnas fecharam depois do corte e entram na folha deste mês como diferença. Qualquer dúvida, fale com o DP.',
        });
      });
    }
    await ask(ctx, story, 'manager', run.periodKey, 'O desconto do plano odontológico mudou de valor. Houve reajuste?');
    const current = await findRun(ctx, runId);
    if (current.publication !== 'complete') return;
    await recordPayment(ctx, { runId, paidOn: current.paymentDate, confirmsAll: true, note: 'Remessa bancária DEMO-0001 confirmada pelo banco.' });
    await closeRun(ctx, { runId });
  },
};
