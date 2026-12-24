/**
 * Operation group `work-access`'s part of the `assets` area's demo, written through the group's own
 * write paths with ids derived from story keys (`assets:…`).
 *
 * - Work Resources: corporate e-mail, the ERP with two levels (consultation, finance; the line
 *   manager approves; reviewed every 180 days), the VPN, and door groups for São Paulo, Manaus,
 *   Curitiba and Lisbon (no approval).
 * - Active access for the cast (e-mail and their site's doors; the developers' VPN; the finance
 *   manager's ERP finance level, whose Access Review is overdue).
 * - The leaver's removals requested for the end of the last day; one removal that failed and waits.
 * - The pre-hire's e-mail approved and waiting for Cleared to Start before it can be activated.
 */
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { Instant, LocalDate, LocalTime, TimeZone } from '../../../kernel/time';
import { relationshipAnchors } from '../equipment/holders';
import { openAccess, recordDemoAccess, writeRemovalFailure, writeRemovalRequest } from './records';
import { writeWorkResource } from './resources';
import { onReviewEscalation, openReview } from './reviews';

const DOORS: Readonly<Record<string, string>> = {
  'sao-paulo': 'Portas — São Paulo',
  'manaus-plant': 'Portas — Fábrica Manaus',
  'curitiba': 'Portas — Armazém Curitiba',
  'lisboa': 'Portas — Lisboa',
};

/** Which cast members get what: their site's doors, e-mail, and the extras. */
const CAST: readonly { slug: string; site: keyof typeof DOORS; email: string; extras?: readonly ('vpn' | 'erp_consultation' | 'erp_finance')[] }[] = [
  { slug: 'developer', site: 'sao-paulo', email: 'lucas.ferraz', extras: ['vpn'] },
  { slug: 'developer-social-name', site: 'sao-paulo', email: 'rafaela.lins', extras: ['vpn'] },
  { slug: 'hr-analyst', site: 'sao-paulo', email: 'bruno.saldanha', extras: ['erp_consultation'] },
  { slug: 'people-assistant', site: 'sao-paulo', email: 'thiago.campos', extras: ['erp_consultation'] },
  { slug: 'finance-manager', site: 'sao-paulo', email: 'financas.gerencia', extras: ['erp_finance', 'vpn'] },
  { slug: 'sales-manager', site: 'sao-paulo', email: 'renato.paiva', extras: ['vpn'] },
  { slug: 'sales-representative-restricted', site: 'sao-paulo', email: 'juliana.nascimento', extras: ['vpn'] },
  { slug: 'production-coordinator', site: 'manaus-plant', email: 'adriana.cavalcante', extras: ['erp_consultation'] },
  { slug: 'operator', site: 'manaus-plant', email: 'josue.tenorio' },
  { slug: 'forklift-operator', site: 'curitiba', email: 'empilhadeira.cwb' },
  { slug: 'europe-manager', site: 'lisboa', email: 'joana.martins' },
];

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const today = story.anchor;
    const resource = async (key: string, input: Parameters<typeof writeWorkResource>[1]) => (await writeWorkResource(ctx, { ...input, newId: story.id(`assets:work-resource:${key}`) })).id;
    const email = await resource('email', { name: 'E-mail corporativo', kind: 'email', levels: [{ code: 'standard', label: 'Padrão' }], approval: 'none' });
    const vpn = await resource('vpn', { name: 'VPN', kind: 'vpn', levels: [{ code: 'standard', label: 'Padrão' }], approval: 'none', reviewIntervalDays: 365 });
    const erp = await resource('erp', {
      name: 'ERP',
      kind: 'application',
      levels: [{ code: 'consultation', label: 'Consulta' }, { code: 'finance', label: 'Financeiro' }],
      approval: 'line_manager',
      reviewIntervalDays: 180,
    });
    const doors = new Map<string, Id>();
    for (const [site, name] of Object.entries(DOORS)) doors.set(site, await resource(`doors-${site}`, { name, kind: 'door_group', levels: [{ code: 'standard', label: 'Padrão' }], approval: 'none' }));

    const relationship = async (slug: string): Promise<Id | null> => {
      const id = story.relationship(`relationship:${slug}`).id;
      try {
        await relationshipAnchors(ctx, id, today);
        return id;
      }
      catch {
        return null;
      }
    };
    const grant = async (relationshipId: Id, key: string, workResourceId: Id, level: string, account: string) => {
      const row = await openAccess(ctx, { newId: story.id(`assets:work-access:${key}`), relationshipId, workResourceId, level, accountIdentifier: account, preApproved: true });
      const activatedAt = Instant.fromLocal(LocalDate.addDays(today, -200), LocalTime.midnight, TimeZone.utc, 'compatible');
      return recordDemoAccess(ctx, { accessId: row.id, accountIdentifier: account, activatedAt });
    };

    for (const member of CAST) {
      const id = await relationship(member.slug);
      if (!id) continue;
      await grant(id, `${member.slug}:email`, email, 'standard', `${member.email}@taruvel.example`);
      await grant(id, `${member.slug}:doors`, doors.get(member.site)!, 'standard', `grupo-${member.site}`);
      for (const extra of member.extras ?? []) {
        if (extra === 'vpn') await grant(id, `${member.slug}:vpn`, vpn, 'standard', member.email);
        else await grant(id, `${member.slug}:erp`, erp, extra === 'erp_finance' ? 'finance' : 'consultation', member.email);
      }
    }

    // The finance manager's ERP finance level: its review fell due twenty days ago and is overdue.
    if (await relationship('finance-manager')) {
      const review = await openReview(ctx, story.id('assets:work-access:finance-manager:erp'), { dueOn: LocalDate.addDays(today, -20), newId: story.id('assets:access-review:finance-erp') });
      if (review) await onReviewEscalation(ctx, review.id);
    }

    // The leaver: every access removed at the end of the last day (requested, not yet confirmed).
    if (await relationship('people-assistant')) {
      const at = Instant.fromLocal(LocalDate.addDays(today, 13), LocalTime.midnight, TimeZone.parse('America/Sao_Paulo'), 'compatible');
      for (const key of ['email', 'doors', 'erp']) {
        await writeRemovalRequest(ctx, { accessId: story.id(`assets:work-access:people-assistant:${key}`), at, reason: 'Desligamento a pedido: último dia de trabalho.', authorized: true, journeyRef: 'demo:offboarding:people-assistant' });
      }
    }

    // A VPN removal that failed and waits in the queue.
    if (await relationship('sales-representative-restricted')) {
      const id = story.id('assets:work-access:sales-representative-restricted:vpn');
      await writeRemovalRequest(ctx, { accessId: id, reason: 'Acesso remoto não é mais necessário na função.', authorized: true });
      await writeRemovalFailure(ctx, { accessId: id, note: 'A conta continua ativa no servidor de VPN; chamado aberto com o suporte.', byProvider: true });
    }

    // The pre-hire's e-mail is approved and waits for Cleared to Start.
    const preHire = await relationship('pre-hire-developer');
    if (preHire) await openAccess(ctx, { newId: story.id('assets:work-access:pre-hire:email'), relationshipId: preHire, workResourceId: email, level: 'standard', accountIdentifier: 'isabela.vieira@taruvel.example', preApproved: true, journeyRef: 'demo:onboarding:pre-hire-developer' });
  },
};
