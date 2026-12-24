/**
 * Operation group `entitlements`'s part of the `time-off` area's demo, through the group's own
 * commands:
 *
 * - the Lisbon entity (`generic` pack) gets a fictional company policy for its annual-leave type:
 *   22 working days per calendar year, granted on the first day and prorated, what is left carried
 *   over until 31 March; its name is the company's own, in European Portuguese, and claims nothing
 *   about Portuguese law;
 * - one Lisbon representative has an opening balance from the entity's Import Run (three days
 *   earned the year before the cutover and agreed to be usable until the end of this year), and
 *   every Lisbon relationship is reconciled as of the anchor date.
 *
 * The Brazilian lots come from the regime replay. A relationship the people port does
 * not know is left out (the runner's bare test context has an empty fake port).
 */
import type { DemoRelationship, DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { typeByCode } from './absence-core';
import { Quantity } from './domain/quantity';
import { recordOpeningBalance } from './opening';
import { savePolicy } from './policies';
import { reconcileRelationship } from './reconcile';

/** The `generic` pack's starter annual-leave type (types group). */
export const ANNUAL_LEAVE_CODE = 'generic.annual_leave';
const LISBON = 'legal-entity:taruvel-europa';

async function seed(ctx: CommandContext, story: DemoStory): Promise<void> {
  const lisbon = story.legalEntity(LISBON);
  const known: DemoRelationship[] = [];
  for (const relationship of story.relationships) {
    if (relationship.legalEntityId !== lisbon.id || relationship.draft) continue;
    if (await people(ctx).employment(ctx, { relationshipId: relationship.id })) known.push(relationship);
  }
  if (known.length === 0) return;
  const { year } = LocalDate.parts(story.anchor);
  const type = await typeByCode(ctx, { code: ANNUAL_LEAVE_CODE, legalEntityId: lisbon.id, on: story.anchor });
  if (!type) return;
  await savePolicy(ctx, {
    name: 'Férias anuais (política da empresa)',
    absenceTypeCode: type.code,
    rules: {
      method: 'front_loaded',
      unit: 'working_days',
      quantity: Quantity.of(22),
      ratePerHour: null,
      frequency: null,
      rounding: { step: Quantity.half, mode: 'nearest' },
      cycle: { anchor: 'calendar_date', month: 1, day: 1 },
      prorate: true,
      seniorityTiers: [],
      carryOver: { cap: null, expiresAfterMonths: 3 },
      negativeLimit: Quantity.zero,
      waitingDays: 0,
      pausingCategories: [],
    },
    audience: { legalEntityIds: [lisbon.id], establishmentIds: [], relationshipKinds: ['employee'], workerCategories: [], unitIds: [] },
    validFrom: LocalDate.of(year - 1, 1, 1),
    state: 'active',
    note: 'Política da empresa para a equipa de Lisboa.',
  });

  const representative = story.relationship('relationship:europe-representative');
  if (known.some(relationship => relationship.id === representative.id)) {
    await recordOpeningBalance(ctx, {
      relationshipId: representative.id,
      absenceTypeCode: type.code,
      quantity: '3',
      earnFrom: LocalDate.of(year - 1, 1, 1),
      earnTo: LocalDate.of(year - 1, 12, 31),
      useBy: LocalDate.of(year, 12, 31),
      expiresOn: LocalDate.of(year + 1, 1, 1),
      importRunId: story.id('time-off:import-run:lisbon-opening'),
    });
  }

  for (const relationship of known) await reconcileRelationship(ctx, relationship.id, story.anchor);
}

export const demo = { seed };
