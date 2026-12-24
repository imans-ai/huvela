/**
 * The `agenda` kernel module's facts in the shared demo story, through its own entry points, for
 * Grupo Taruvel:
 *
 * - The Responsibility Matrix of Taruvel Indústria: payroll, eSocial and FGTS with the payroll
 *   analysts; the taxes with the external accounting office (named in text: "nobody in Huvela");
 *   the 13th salary with the HR generalist persona by name; the Organization's own items with the HR
 *   generalists; the annual statements left empty, so the calendar shows the warning. Taruvel
 *   Logística has only its payroll cell set.
 * - A recurring Organization item, "send the payroll inputs to the external accountant by the 5th
 *   business day", answered by the accounting office, and a one-off task for the HR generalist.
 * - Marks on the `br` statutory calendar of Taruvel Indústria for the two months before the anchor:
 *   every deadline done with a note except the latest FGTS deposit, left overdue, and the first
 *   EFD-Reinf deadline, waived because the company had no withholding that month. The upcoming and
 *   due-soon items come from the calendar itself.
 *
 * The grouped "vacation notices due" item, the benefit request of the employee on sick leave
 * (restricted to readers with its class) and the expected return come from the time-off area's
 * source, not from here. Read by `server/demo/seeds.ts`; never in the production bundle.
 */
import type { DemoSeed, DemoStory } from '../../demo';
import type { CommandContext } from '../http';
import { LocalDate } from '../time';
import { markItem } from './mark-item';
import { saveOrganizationItem } from './organization-items';
import { gather } from './read';
import { setResponsibility } from './responsibility';

const ACCOUNTING_OFFICE = 'Escritório Contábil Andrade & Lima (terceirizado)';

async function matrix(ctx: CommandContext, story: DemoStory): Promise<void> {
  const industria = story.legalEntity('legal-entity:taruvel-industria').id;
  const logistica = story.legalEntity('legal-entity:taruvel-logistica').id;
  const from = story.date({ years: -1 });
  const hr = story.persona('hr_generalist').personId;
  const cells = [
    { legalEntityId: industria, family: 'payroll', holder: { kind: 'profile', profile: 'payroll_analyst' } },
    { legalEntityId: industria, family: 'esocial', holder: { kind: 'profile', profile: 'payroll_analyst' } },
    { legalEntityId: industria, family: 'fgts', holder: { kind: 'profile', profile: 'payroll_analyst' } },
    { legalEntityId: industria, family: 'taxes', holder: { kind: 'external', name: ACCOUNTING_OFFICE } },
    { legalEntityId: industria, family: 'thirteenth', holder: { kind: 'person', personId: hr } },
    { legalEntityId: industria, family: 'organization', holder: { kind: 'profile', profile: 'hr_generalist' } },
    { legalEntityId: logistica, family: 'payroll', holder: { kind: 'profile', profile: 'payroll_analyst' } },
  ] as const;
  for (const cell of cells) {
    await setResponsibility(ctx, { ...cell, from, reason: 'Matriz inicial de responsabilidades do DP.' });
  }
}

async function organizationItems(ctx: CommandContext, story: DemoStory): Promise<void> {
  const industria = story.legalEntity('legal-entity:taruvel-industria').id;
  await saveOrganizationItem(ctx, {
    legalEntityId: industria,
    title: 'Enviar os insumos da folha ao contador externo',
    family: 'payroll',
    kind: 'recurring_event',
    schedule: { kind: 'monthly', rule: { kind: 'relative', amount: 5, unit: 'business_days', direction: 'after', dayKind: 'labour' } },
    responsible: { kind: 'external', name: ACCOUNTING_OFFICE },
    activeFrom: LocalDate.startOfMonth(story.date({ years: -1 })),
    note: 'Ponto, afastamentos, admissões e desligamentos do mês, conferidos pelo DP antes do envio.',
  });
  await saveOrganizationItem(ctx, {
    legalEntityId: industria,
    title: 'Revisar o regulamento interno de férias antes da programação anual',
    family: 'organization',
    kind: 'task',
    schedule: { kind: 'once', date: story.date({ days: 5 }) },
    responsible: { kind: 'person', personId: story.persona('hr_generalist').personId },
    activeFrom: story.date({ days: -10 }),
  });
}

async function marks(ctx: CommandContext, story: DemoStory): Promise<void> {
  const industria = story.legalEntity('legal-entity:taruvel-industria').id;
  const past = await gather(ctx, { from: story.date({ months: -2 }), to: story.date({ days: -1 }), legalEntityIds: [industria], families: null });
  const statutory = past.items.filter(entry => entry.item.statutory && entry.completion === 'open' && !entry.authoritative);
  const latestFgts = statutory.filter(entry => entry.item.key.includes('fgts_monthly')).sort((a, b) => LocalDate.compare(b.item.due, a.item.due))[0];
  const firstReinf = statutory.filter(entry => entry.item.key.includes('efd_reinf_monthly')).sort((a, b) => LocalDate.compare(a.item.due, b.item.due))[0];
  for (const entry of statutory) {
    if (entry === latestFgts) continue;
    const waived = entry === firstReinf;
    await markItem(ctx, {
      legalEntityId: industria,
      family: entry.item.family,
      key: entry.item.key,
      due: entry.item.due,
      completion: waived ? 'waived' : 'done',
      evidence: waived ? null : { kind: 'note' },
      note: waived
        ? 'Não se aplica neste mês: não houve retenção sobre serviços tomados.'
        : 'Concluído no prazo; comprovante arquivado na pasta do mês.',
    });
  }
}

export const demo: DemoSeed = {
  dependsOn: ['structure', 'access', 'calendar'],
  async seed(ctx, story) {
    await matrix(ctx, story);
    await organizationItems(ctx, story);
    await marks(ctx, story);
  },
};
