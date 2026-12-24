/**
 * Operation group `equipment`'s part of the `assets` area's demo: Grupo Taruvel's equipment,
 * written through the group's own write paths with ids derived from story keys (`assets:…`).
 *
 * - Asset Types: the starter ones (notebook, monitor, mobile phone and badge one by one; uniform and
 *   headset by quantity), installed by the defaults.
 * - About thirty Assets across São Paulo, Manaus, Curitiba and Lisbon; one `in_repair` (came back
 *   damaged), one `missing` (a lost badge); a time-keeping terminal held by the Manaus plant floor.
 * - Kits: everyone (badge), office (notebook), developers (a second monitor), Manaus production
 *   (three uniforms).
 * - Custody for the cast: notebooks, monitors, phones, badges and uniforms; a loaned monitor past
 *   its expected return (overdue); the leaver's return lines due on the last day; a lost badge
 *   resolved by replacement and an open malfunction in the queue; the pre-hire's Kit planned with a
 *   notebook reserved; an item request that went straight to the queue; the sales representative
 *   dismissed five months ago, whose phone came back and whose notebook did not (one `not_returned`
 *   occurrence, no Charge Referral).
 *
 * The HR analyst's term is recorded from fictional paper evidence; the developer's is waiting.
 * Both physical Returns issue receipts. A relationship the people area has not seeded is skipped.
 */
import { and, eq } from 'drizzle-orm';
import type { DemoStory } from '../../../demo';
import { type CommandContext, isDemoLoad } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { isDemoOrganization } from '../../../kernel/seeding';
import { Instant, LocalDate } from '../../../kernel/time';
import { ensureStarterTypes } from './defaults';
import type { Condition } from './domain/model';
import { findDelivery, writeDelivery, writeSignedTerm } from './deliveries';
import { relationshipAnchors } from './holders';
import { writeAsset } from './inventory';
import { resolveKitFor, writeKit } from './kits';
import { writeOccurrence, writeResolution } from './occurrences';
import { openProvisions, reserveAsset } from './provisions';
import { openReturnsDue, writeReturn } from './returns';
import { writeRequest } from './requests';
import { assetsEquipmentAction, assetsProvision, assetsType } from './schema';
import { writeSettings } from './settings';

type TypeCode = 'notebook' | 'monitor' | 'mobile_phone' | 'badge' | 'uniform' | 'headset';

interface DemoAsset {
  readonly tag: string;
  readonly type: TypeCode;
  readonly model: string;
  readonly legalEntity: string;
  readonly establishment: string;
  readonly workLocation?: string;
}

const SP = { legalEntity: 'legal-entity:taruvel-industria', establishment: 'establishment:sao-paulo', workLocation: 'work-location:sao-paulo-office' };
const MAO = { legalEntity: 'legal-entity:taruvel-industria', establishment: 'establishment:manaus', workLocation: 'work-location:manaus-plant' };
const CWB = { legalEntity: 'legal-entity:taruvel-logistica', establishment: 'establishment:curitiba', workLocation: 'work-location:curitiba-warehouse' };
const LIS = { legalEntity: 'legal-entity:taruvel-europa', establishment: 'establishment:lisboa', workLocation: 'work-location:lisboa-office' };

/** Generic models and plausible, fictional serial patterns (no real product names). */
const ASSETS: readonly DemoAsset[] = [
  ...['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008'].map(n => ({ tag: `NB-${n}`, type: 'notebook' as const, model: 'Notebook 14" padrão', ...SP })),
  { tag: 'NB-0101', type: 'notebook', model: 'Notebook 14" padrão', ...MAO },
  { tag: 'NB-0102', type: 'notebook', model: 'Notebook 14" padrão', ...MAO },
  { tag: 'NB-0201', type: 'notebook', model: 'Notebook 14" padrão', ...LIS },
  { tag: 'NB-0301', type: 'notebook', model: 'Terminal de apontamento', ...MAO },
  ...['0001', '0002', '0003', '0004'].map(n => ({ tag: `MN-${n}`, type: 'monitor' as const, model: 'Monitor 24"', ...SP })),
  { tag: 'NB-0009', type: 'notebook', model: 'Notebook 14" padrão', ...SP },
  ...['0001', '0002', '0003', '0004'].map(n => ({ tag: `CL-${n}`, type: 'mobile_phone' as const, model: 'Celular corporativo', ...SP })),
  ...['0001', '0002', '0003', '0004', '0005'].map(n => ({ tag: `CR-SP-${n}`, type: 'badge' as const, model: 'Crachá de acesso', ...SP })),
  ...['0001', '0002', '0003', '0004'].map(n => ({ tag: `CR-MAO-${n}`, type: 'badge' as const, model: 'Crachá de acesso', ...MAO })),
  { tag: 'CR-CWB-0001', type: 'badge', model: 'Crachá de acesso', ...CWB },
  { tag: 'CR-LIS-0001', type: 'badge', model: 'Cartão de acesso', ...LIS },
];

const serialOf = (tag: string) => `SN${tag.replace(/[^0-9A-Z]/g, '')}7Q`;

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    if (!isDemoLoad(ctx.operation) || !await isDemoOrganization(ctx)) {
      throw new Error('Only the demo loader can seed equipment');
    }
    const of = ctx.organization.id;
    await ensureStarterTypes(ctx);
    const types = new Map((await ctx.tx.select().from(assetsType).where(eq(assetsType.organizationId, of))).map(row => [row.code, row.id]));
    const typeId = (code: TypeCode): Id => {
      const found = types.get(code);
      if (!found) throw new TypeError(`assets demo: the starter Asset Type ${code} is missing`);
      return found;
    };
    const workLocationId = (key: string) => story.workLocations.find(item => item.key === key)?.id ?? null;
    const today = story.anchor;

    await writeSettings(ctx, {
      graceDays: 10,
      shippingInstructions: 'Trabalho remoto: embale o equipamento na caixa original, use o código de postagem enviado pelo RH e informe aqui o número de rastreio.',
    });

    const assetIds = new Map<string, Id>();
    for (const item of ASSETS) {
      const id = story.id(`assets:asset:${item.tag}`);
      await writeAsset(ctx, {
        newId: id,
        assetTypeId: typeId(item.type),
        tag: item.tag,
        serialNumber: serialOf(item.tag),
        model: item.model,
        legalEntityId: story.legalEntity(item.legalEntity).id,
        establishmentId: story.establishment(item.establishment).id,
        workLocationId: item.workLocation ? workLocationId(item.workLocation) : null,
      });
      assetIds.set(item.tag, id);
    }
    const asset = (tag: string): Id => assetIds.get(tag)!;

    await writeKit(ctx, { newId: story.id('assets:kit:everyone'), name: 'Todos', lines: [{ kind: 'asset_type', assetTypeId: typeId('badge'), quantity: 1 }] });
    await writeKit(ctx, {
      newId: story.id('assets:kit:office'),
      name: 'Escritório',
      predicates: { workLocationIds: [workLocationId(SP.workLocation), workLocationId(LIS.workLocation)].filter((id): id is Id => id !== null), arrangements: ['on_site', 'hybrid', 'remote'] },
      lines: [{ kind: 'asset_type', assetTypeId: typeId('notebook'), quantity: 1 }],
    });
    await writeKit(ctx, {
      newId: story.id('assets:kit:developers'),
      name: 'Desenvolvimento',
      predicates: { jobIds: [story.job('job:software-developer').id] },
      lines: [{ kind: 'asset_type', assetTypeId: typeId('notebook'), quantity: 1 }, { kind: 'asset_type', assetTypeId: typeId('monitor'), quantity: 1 }],
    });
    await writeKit(ctx, {
      newId: story.id('assets:kit:manaus-production'),
      name: 'Produção Manaus',
      predicates: { unitIds: [story.unit('unit:production').id] },
      lines: [{ kind: 'asset_type', assetTypeId: typeId('uniform'), quantity: 3 }],
    });

    /** The relationship of a story slug, or `null` when the people area has not seeded it. */
    const holder = async (slug: string): Promise<Id | null> => {
      const id = story.relationship(`relationship:${slug}`).id;
      try {
        await relationshipAnchors(ctx, id, today);
        return id;
      }
      catch {
        return null;
      }
    };
    const deliver = async (slug: string, key: string, lines: readonly { tag?: string; type?: TypeCode; quantity?: number; condition?: Condition; expectedReturn?: LocalDate }[], daysAgo: number, term = false) => {
      const relationshipId = await holder(slug);
      if (!relationshipId) return null;
      return writeDelivery(ctx, {
        holder: { kind: 'relationship', relationshipId },
        lines: lines.map(line => ({
          assetId: line.tag ? asset(line.tag) : null,
          assetTypeId: line.type ? typeId(line.type) : null,
          quantity: line.quantity ?? null,
          conditionOut: line.condition ?? 'good',
          expectedReturn: line.expectedReturn ?? null,
        })),
        place: 'Recepção do RH',
        deliveredAt: Instant.parse(`${LocalDate.addDays(today, -daysAgo)}T13:00:00Z`),
        ids: {
          delivery: story.id(`assets:delivery:${key}`),
          custodies: lines.map((_, index) => story.id(`assets:custody:${key}:${index}`)),
          ...(term ? { term: story.id(`assets:term:${key}`), request: story.id(`assets:term-request:${key}`) } : {}),
        },
        authorized: true,
        term,
      });
    };

    await deliver('developer', 'developer', [{ tag: 'NB-0001' }, { tag: 'MN-0001' }, { tag: 'CR-SP-0001' }], 400, true);
    await deliver('developer-social-name', 'developer-social-name', [{ tag: 'NB-0002' }, { tag: 'MN-0002' }, { tag: 'CR-SP-0002' }], 300);
    await deliver('people-manager', 'people-manager-notebook', [{ tag: 'NB-0007' }], 90);
    // These two provisions are delivered by the issuance seed so the receipts appear in both portals.
    for (const [slug, type] of [['people-manager', 'mobile_phone'], ['payroll-analyst', 'notebook']] as const) {
      const relationshipId = await holder(slug);
      if (relationshipId) await openProvisions(ctx, { relationshipId, origin: 'manual', lines: [{ assetTypeId: typeId(type), quantity: 1 }] });
    }
    const signed = await deliver('hr-analyst', 'hr-analyst', [{ tag: 'NB-0003' }, { tag: 'CR-SP-0003' }], 600, true);
    if (signed?.termRequestId) {
      await writeSignedTerm(ctx, await findDelivery(ctx, signed.deliveryId), {
        signedOn: LocalDate.addDays(today, -600),
        file: { name: 'termo-assinado-demonstracao.html', generated: 'text/html', bytes: new TextEncoder().encode('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><h1>Termo assinado — demonstração</h1><p>Exemplo fictício, sem validade. Recebi o notebook NB-0003 e o crachá CR-SP-0003.</p><p>Assinatura manuscrita simulada.</p></html>') },
      });
    }
    await deliver('people-assistant', 'people-assistant', [{ tag: 'NB-0004' }, { tag: 'CL-0001' }, { tag: 'CR-SP-0004' }], 500);
    await deliver('sales-manager', 'sales-manager', [{ tag: 'NB-0005' }, { tag: 'CL-0002' }], 700);
    await deliver('marketing-analyst', 'marketing-loan', [{ tag: 'MN-0003', expectedReturn: LocalDate.addDays(today, -15) }], 60);
    await deliver('production-coordinator', 'production-coordinator', [{ tag: 'NB-0101' }, { tag: 'CR-MAO-0001' }, { type: 'uniform', quantity: 3 }], 800);
    // The employee persona receives their badge and production Kit uniforms at the Manaus counter.
    const lost = await deliver('operator-2', 'operator-2', [{ tag: 'CR-MAO-0003' }, { type: 'uniform', quantity: 3 }], 650);
    await deliver('forklift-operator', 'forklift-operator', [{ tag: 'CR-CWB-0001' }], 365);
    await deliver('europe-manager', 'europe-manager', [{ tag: 'NB-0201' }, { tag: 'CR-LIS-0001' }], 900);
    await deliver('quality-analyst', 'quality-analyst', [{ tag: 'NB-0102', condition: 'good' }], 200);

    // The time-keeping terminal is held by the Manaus plant floor, with its coordinator answerable for it.
    const floor = workLocationId(MAO.workLocation);
    const coordinator = await holder('production-coordinator');
    if (floor) {
      await writeDelivery(ctx, {
        holder: { kind: 'work_location', workLocationId: floor, responsibleRelationshipId: coordinator },
        lines: [{ assetId: asset('NB-0301'), conditionOut: 'good' }],
        place: 'Chão de fábrica',
        ids: { delivery: story.id('assets:delivery:terminal'), custodies: [story.id('assets:custody:terminal:0')] },
        authorized: true,
        term: false,
      });
    }

    // A notebook came back damaged and is in repair.
    const quality = await holder('quality-analyst');
    if (quality) {
      await writeReturn(ctx, {
        custodyId: story.id('assets:custody:quality-analyst:0'),
        condition: 'damaged',
        notes: 'Tela trincada; enviado para assistência.',
        reason: 'returned',
        authorized: true,
        ids: { return: story.id('assets:return:quality-notebook'), receipt: story.id('assets:receipt:quality-notebook') },
      });
    }

    // A lost badge, resolved by replacement: the old one stays missing, the new one is delivered.
    if (lost) {
      const occurrence = await writeOccurrence(ctx, {
        newId: story.id('assets:occurrence:lost-badge'),
        custodyId: story.id('assets:custody:operator-2:0'),
        kind: 'loss',
        occurredOn: LocalDate.addDays(today, -40),
        description: 'Crachá perdido no trajeto para a fábrica.',
      });
      await writeResolution(ctx, { occurrenceId: occurrence.id, outcome: 'replace', note: 'Novo crachá emitido.', authorized: true });
      const relationshipId = (await holder('operator-2'))!;
      // The resolution opened the replacement's Provision line.
      const [replacement] = await ctx.tx.select().from(assetsProvision)
        .where(and(eq(assetsProvision.organizationId, of), eq(assetsProvision.relationshipId, relationshipId), eq(assetsProvision.state, 'planned')));
      if (replacement) {
        await writeDelivery(ctx, {
          holder: { kind: 'relationship', relationshipId },
          lines: [{ provisionId: replacement.id, assetId: asset('CR-MAO-0004'), conditionOut: 'good' }],
          place: 'Portaria da fábrica',
          ids: { delivery: story.id('assets:delivery:operator-2-badge'), custodies: [story.id('assets:custody:operator-2-badge:0')] },
          authorized: true,
          term: false,
        });
      }
    }

    // An open malfunction in the queue.
    if (await holder('sales-manager')) {
      await writeOccurrence(ctx, {
        newId: story.id('assets:occurrence:phone-malfunction'),
        custodyId: story.id('assets:custody:sales-manager:1'),
        kind: 'malfunction',
        occurredOn: LocalDate.addDays(today, -3),
        description: 'O celular desliga sozinho durante as ligações.',
      });
    }

    // The leaver: every returnable item is due on the last day.
    const leaver = await holder('people-assistant');
    if (leaver) await openReturnsDue(ctx, { relationshipId: leaver, dueOn: LocalDate.addDays(today, 12), journeyRef: 'demo:offboarding:people-assistant' });

    // Journeys seed before equipment. Fill the onboarding action's reference using the Kits
    // installed above, then reserve the developer's notebook against that real Provision.
    const preHire = await holder('pre-hire-developer');
    if (preHire) {
      const [run] = await ctx.tx.select().from(assetsEquipmentAction).where(and(
        eq(assetsEquipmentAction.organizationId, of), eq(assetsEquipmentAction.relationshipId, preHire), eq(assetsEquipmentAction.action, 'assets.provide_equipment'),
      )).limit(1);
      const date = run?.referenceDate ?? story.relationship(story.cases.preHire).start;
      const ref = run?.ref ?? 'demo:onboarding:pre-hire-developer';
      const existing = await ctx.tx.select().from(assetsProvision).where(and(eq(assetsProvision.organizationId, of), eq(assetsProvision.journeyRef, ref)));
      const kit = await resolveKitFor(ctx, { relationshipId: preHire, date });
      const lines = existing.length > 0
        ? existing
        : await openProvisions(ctx, {
            relationshipId: preHire,
            origin: 'kit',
            lines: kit.lines.flatMap(line => line.kind === 'asset_type' ? [{ assetTypeId: line.assetTypeId, quantity: line.quantity, kitIds: line.kitIds }] : []),
            journeyRef: ref,
          });
      const notebook = lines.find(line => line.assetTypeId === typeId('notebook'));
      if (notebook) await reserveAsset(ctx, { provisionId: notebook.id, assetId: asset('NB-0006'), until: LocalDate.addDays(date, 4), authorized: true });
    }

    // The sales representative dismissed five months ago: the phone came back, the notebook did not.
    const dismissed = await deliver('terminated-sales-representative', 'terminated-sales-representative', [{ tag: 'NB-0009' }, { tag: 'CL-0003' }], 900);
    if (dismissed) {
      const lastDay = story.relationship('relationship:terminated-sales-representative').end ?? LocalDate.addDays(today, -160);
      await writeReturn(ctx, {
        custodyId: story.id('assets:custody:terminated-sales-representative:1'),
        condition: 'worn',
        reason: 'returned',
        receivedAt: Instant.parse(`${lastDay}T15:00:00Z`),
        authorized: true,
        ids: { return: story.id('assets:return:terminated-phone'), receipt: story.id('assets:receipt:terminated-phone') },
      });
      await writeOccurrence(ctx, {
        newId: story.id('assets:occurrence:not-returned-notebook'),
        custodyId: story.id('assets:custody:terminated-sales-representative:0'),
        kind: 'not_returned',
        occurredOn: LocalDate.addDays(lastDay, 11),
        description: 'not_returned_after_grace',
      });
    }

    // A request that needed no approval and went straight to the queue.
    const marketing = await holder('marketing-analyst');
    if (marketing) {
      await writeRequest(ctx, { newId: story.id('assets:request:headset'), relationshipId: marketing, assetTypeId: typeId('headset'), quantity: 1, justification: 'Reuniões remotas frequentes com agências.' });
    }
  },
};
