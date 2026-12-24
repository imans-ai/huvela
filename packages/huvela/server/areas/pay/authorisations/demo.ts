/**
 * Operation group `authorisations`'s part of the `pay` area's demo: the operational Recurring Pay
 * Elements of the Manaus plant with the Deduction Authorisations they rest on, each on a different
 * person, recorded by the payroll analyst persona through the entry point:
 *
 * - an alimony order with its Payee (a court order: fictional case number, Payee and Pix key);
 * - a consigned-credit instalment ("Crédito do Trabalhador", a government instruction);
 * - a member's union dues (the worker's own authorisation, with a limit);
 * - an Opposition Record to the plant agreement's contribution clause, received in person, when
 *   the story's agreements carry an approved clause for the plant.
 *
 * Every name, number and key is fictional. In a load without the analyst persona (a test over a
 * fake people port), or whose analyst holds no `huvela.pay.manage`, nothing is recorded.
 */
import type { PermissionCode } from '@imans/app-kit';
import { type DemoStory, asPersona } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { myAccess } from '../../../kernel/access';
import { getAgreement, listAgreements } from '../../../kernel/rules';
import { LocalDate } from '../../../kernel/time';
import { elementByCode } from '../elements';
import { startRecurring } from '../recurring/recurring';
import { recordAuthorisation, recordOpposition, savePayee } from './authorisations';

const PERMISSIONS: readonly PermissionCode[] = [
  'huvela.pay.view', 'huvela.pay.manage', 'huvela.payroll_financial.read', 'huvela.payroll_restricted.read', 'huvela.payroll_restricted.manage',
  'huvela.protected.read', 'huvela.protected.manage', 'huvela.compensation.read',
];

/** A fictional evidence reference: the demo stores no Documents (the loader holds no Grant to store one). */
const evidence = (story: DemoStory, key: string) => story.id(`pay-authorisations:evidence:${key}`);

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const start = LocalDate.addMonths(story.anchor, -3);
    const from = LocalDate.parse(`${start.slice(0, 7)}-01`);
    await asPersona(ctx, { story, persona: 'payroll_analyst', permissions: PERMISSIONS }, async (as) => {
      // A load without the pay area's reference defaults gives the analyst no `huvela.pay.manage`: nothing is recorded.
      if (!(await myAccess(as, {})).grantCapabilities.includes('huvela.pay.manage')) return;
      const alimony = await elementByCode(as, 'alimony');
      const credit = await elementByCode(as, 'worker_credit_instalment');
      const dues = await elementByCode(as, 'union_dues');

      const ordered = story.relationship('relationship:operator-5');
      if (alimony) {
        const order = await recordAuthorisation(as, {
          id: story.id('pay-authorisations:alimony'),
          relationshipId: ordered.id,
          basis: 'court_order',
          evidenceDocumentId: evidence(story, 'alimony'),
          reference: 'Processo 0000000-00.0000.8.04.0001 (fictício)',
          validFrom: from,
          note: 'Pensão alimentícia: valor fixo mensal, conforme ofício judicial fictício de demonstração.',
        });
        const payee = await savePayee(as, {
          authorisationId: order.id,
          name: 'Maria Sarmento Lima (fictícia)',
          scheme: 'br_pix',
          details: { keyKind: 'email', key: 'beneficiaria.demo@exemplo.example' },
        }, { expectedVersion: order.version });
        await startRecurring(as, {
          id: story.id('pay-recurring:alimony'),
          relationshipId: ordered.id,
          elementId: alimony.id,
          origin: 'court_order',
          terms: { kind: 'fixed_amount', amount: '450.00' },
          from,
          authorisationId: payee.id,
          decisionRef: 'Ofício judicial fictício nº 123/demo',
        });
      }

      const borrower = story.relationship('relationship:operator-4');
      if (credit) {
        const loan = await recordAuthorisation(as, {
          id: story.id('pay-authorisations:worker-credit'),
          relationshipId: borrower.id,
          basis: 'government_instruction',
          evidenceDocumentId: evidence(story, 'worker-credit'),
          reference: 'Contrato DEMO-CT-0001',
          limitKind: 'set_off_cap',
          validFrom: from,
          validUntil: LocalDate.addMonths(from, 24),
        });
        await savePayee(as, {
          authorisationId: loan.id,
          name: 'Banco Fictício de Crédito S.A.',
          identifier: story.fictionalCnpj('pay-authorisations:lender'),
        }, { expectedVersion: loan.version });
        await startRecurring(as, {
          id: story.id('pay-recurring:worker-credit'),
          relationshipId: borrower.id,
          elementId: credit.id,
          origin: 'government_instruction',
          terms: { kind: 'fixed_amount', amount: '186.40' },
          from,
          authorisationId: loan.id,
          decisionRef: 'Relatório mensal do Crédito do Trabalhador (DEMO)',
        });
      }

      const member = story.relationship('relationship:operator-7');
      if (dues) {
        const own = await recordAuthorisation(as, {
          id: story.id('pay-authorisations:union-dues'),
          relationshipId: member.id,
          basis: 'individual_authorisation',
          evidenceDocumentId: evidence(story, 'union-dues'),
          limitKind: 'rate',
          limitRate: '0.02',
          validFrom: LocalDate.max(from, member.start),
        });
        await startRecurring(as, {
          id: story.id('pay-recurring:union-dues'),
          relationshipId: member.id,
          elementId: dues.id,
          origin: 'manual',
          terms: { kind: 'rate_of_base', rate: '0.01' },
          from: LocalDate.max(from, member.start),
          authorisationId: own.id,
          reason: 'Mensalidade sindical autorizada pela trabalhadora, por escrito.',
        });
      }

      // The plant agreement's clause the opposition is to: any approved clause of an agreement covering Manaus.
      const plant = story.establishment('establishment:manaus').id;
      const agreements = (await listAgreements(as, {})).agreements.filter(item => item.scope.some(line => line.establishmentId === plant));
      for (const agreement of agreements) {
        const detail = await getAgreement(as, { id: agreement.id });
        const version = detail.clauses.flatMap(clause => clause.versions).find(item => item.state === 'approved');
        if (!version) continue;
        const opposing = story.relationship('relationship:operator-6');
        await recordOpposition(as, {
          relationshipId: opposing.id,
          agreementId: agreement.id,
          clauseVersionId: version.id,
          receivedOn: LocalDate.addDays(story.anchor, -12),
          channel: 'in_person',
          note: 'Carta de oposição entregue pessoalmente no RH da fábrica (texto fictício).',
        });
        break;
      }
    });
  },
};
