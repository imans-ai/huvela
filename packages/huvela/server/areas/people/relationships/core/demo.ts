/**
 * Operation group `relationships/core`'s part of the `people` area's demo: the story's
 * relationships of kinds employee, intern and officer in the three Legal Entities, drafted and
 * confirmed through the group's own write path with the story's ids, so that links, Grants and
 * cases seeded by kernel modules already point at them.
 *
 * - Worker Categories are the serving pack's default for each kind at seed time, never typed here;
 *   the Brazil pack's part (`./../pack-br/demo.ts`) gives the apprentice and the intern their own
 *   Tabela 01 categories, terms and External Party.
 * - The intern, the apprentice and the recent hire on a trial contract (the pack's subtype, from
 *   `withPackCategory`) have a fixed term ending on the story's end date; everyone else is indefinite. The pre-hire is a confirmed future start,
 *   and a hire the story still prepares (`draft`) stays a draft; the person with two relationships
 *   is an employee of the main entity and an officer of the logistics one.
 * - Each Legal Entity has its own Registration Series format, and the terms-ending worklist looks
 *   six months ahead, so the intern shows on it.
 *
 * Relationships that have already ended (the terminated sales representative, the first half of the
 * rehire and of the group transfer) are seeded by the `chains` group's part. The contractor and the
 * external workers are the `relationships/external` group's, whose External Parties (named by this
 * part's intern and apprentice) and engagements this part seeds first and last. Managers come from
 * the `management` group's part.
 *
 * Every hire also carries the four placement groups (work setting, assignment, Cost Allocation,
 * Reporting Line) from the placement group's `placementFactsOf`.
 *
 * Every hire on payroll also carries base
 * default Pay Schedule. A few people (`RAISED`) were hired at a lower amount and received a merit
 * `pay_change` four months ago, applied through the Movement core, so their history has two rows.
 * The amounts are fictional and depend only on the Job and the relationship's key. The `people`
 * area cannot import `pay` (lint), so the values are written here in the fact group's input shape.
 */
import type { DemoRelationship, DemoStory } from '../../../../demo';
import type { CommandContext } from '../../../../kernel/http';
import { LocalDate } from '../../../../kernel/time';
import { storeSetting } from '../../identity/persons/settings';
import { withPackCategory } from '../../pack-br/demo';
import { seedEngagements, seedExternalParties } from '../external/demo';
import { isNonEmployeeKind } from '../external/domain/guardrails';
import { placementFactsOf } from '../placement/demo';
import { applyMovement, insertMovement, validateMovement } from './movements';
import type { ContractTermsInput } from './fact-groups';
import { confirmDraft, insertDraft } from './relationships';
import { findRelationship } from './rows';
import { registrationFormatsSetting, termEndingLeadDaysSetting } from './settings';

/** The format of each story Legal Entity's Registration Series, by story key. */
const FORMATS: Readonly<Record<string, string>> = {
  'legal-entity:taruvel-industria': '{seq:6}',
  'legal-entity:taruvel-logistica': 'LG-{seq:5}',
  'legal-entity:taruvel-europa': 'EU{seq:4}',
};

/** Whether the relationship is in this part's scope: an employment kind (`../external/demo.ts` seeds the others), not already ended by a termination. */
function seeded(relationship: DemoRelationship, anchor: LocalDate): boolean {
  if (isNonEmployeeKind(relationship.kind)) return false;
  if (relationship.end === null || relationship.endReason === 'end_of_term') return true;
  return LocalDate.compare(relationship.end, anchor) >= 0;
}

/** Monthly base pay by Job, in cents of the Legal Entity's currency: reais in Brazil, euros in Lisbon. */
const MONTHLY: Readonly<Record<string, { readonly brl: number; readonly eur: number }>> = {
  'job:chief-executive': { brl: 4_850_000, eur: 1_200_000 },
  'job:director': { brl: 3_200_000, eur: 900_000 },
  'job:manager': { brl: 1_850_000, eur: 520_000 },
  'job:coordinator': { brl: 1_100_000, eur: 380_000 },
  'job:maintenance-technician': { brl: 520_000, eur: 210_000 },
  'job:quality-analyst': { brl: 610_000, eur: 240_000 },
  'job:sales-representative': { brl: 540_000, eur: 230_000 },
  'job:marketing-analyst': { brl: 680_000, eur: 250_000 },
  'job:hr-analyst': { brl: 640_000, eur: 245_000 },
  'job:payroll-analyst': { brl: 660_000, eur: 245_000 },
  'job:accountant': { brl: 820_000, eur: 300_000 },
  'job:software-developer': { brl: 1_050_000, eur: 360_000 },
  'job:administrative-assistant': { brl: 320_000, eur: 165_000 },
};

/** Hourly base pay by Job, in cents (the Manaus production floor and the apprentice). */
const HOURLY: Readonly<Record<string, number>> = {
  'job:production-operator': 1_240,
  'job:forklift-operator': 1_310,
  'job:industrial-apprentice': 790,
};

/** The intern's monthly stipend and an officer's monthly fee floor, in cents. */
const STIPEND = 180_000;

/** People hired at a lower amount and raised on merit four months ago. */
const RAISED = ['relationship:developer', 'relationship:hr-analyst', 'relationship:accountant', 'relationship:production-coordinator'];

/** A personal step of 0 to 8 percent, from the relationship's key only. */
function step(key: string): number {
  let sum = 0;
  for (const char of key) sum = (sum + char.charCodeAt(0)) % 997;
  return sum % 9;
}

/** Cents as a decimal text: `654321` is `"6543.21"`. */
function decimal(cents: number): string {
  const whole = Math.floor(cents / 100);
  return `${whole}.${String(cents % 100).padStart(2, '0')}`;
}

/** The job key of a relationship, from the story's Jobs. */
function jobKeyOf(story: DemoStory, relationship: DemoRelationship): string | null {
  return story.jobs.find(job => job.id === relationship.jobId)?.key ?? null;
}

/** Base pay in cents as of today, with its Pay Unit (`null`: nothing to record). */
function payOf(story: DemoStory, relationship: DemoRelationship): { cents: number; payUnit: 'monthly' | 'hourly' } | null {
  const job = jobKeyOf(story, relationship);
  const euro = story.legalEntities.find(entity => entity.id === relationship.legalEntityId)?.currency === 'EUR';
  const personal = (cents: number) => Math.round((cents * (100 + step(relationship.key))) / 100);
  if (job && HOURLY[job] !== undefined) return { cents: personal(HOURLY[job]!), payUnit: 'hourly' };
  if (relationship.kind === 'intern') return { cents: STIPEND, payUnit: 'monthly' };
  // A Job the table does not price is paid as an administrative assistant: every hire on payroll needs base pay.
  const monthly = (job ? MONTHLY[job] : undefined) ?? MONTHLY['job:administrative-assistant'];
  if (!monthly) return null;
  return { cents: personal(euro ? monthly.eur : monthly.brl), payUnit: 'monthly' };
}

/**
 * The value of the fact group `base_pay` a story hire carries, in the fact group's input shape:
 * this part's hires and the chains part's ended ones. Nothing when the relationship has no pay.
 */
export function basePayOf(story: DemoStory, relationship: DemoRelationship): Record<string, unknown> {
  const pay = payOf(story, relationship);
  if (!pay) return {};
  const cents = RAISED.includes(relationship.key) ? Math.round((pay.cents * 92) / 100) : pay.cents;
  return { base_pay: { amount: decimal(cents), payUnit: pay.payUnit } };
}

/** The merit raise of a relationship in `RAISED`: base pay as of today, four months ago. */
async function raise(ctx: CommandContext, story: DemoStory, relationship: DemoRelationship): Promise<void> {
  const pay = payOf(story, relationship);
  const entity = story.legalEntities.find(candidate => candidate.id === relationship.legalEntityId);
  const effectiveDate = LocalDate.addMonths(story.anchor, -4);
  if (!pay || !entity || LocalDate.compare(relationship.start, effectiveDate) >= 0) return;
  const subject = { id: relationship.id, personId: relationship.personId, legalEntityId: relationship.legalEntityId, country: entity.country, kind: relationship.kind };
  const validated = await validateMovement(ctx, { subject, type: 'pay_change', reasonCode: 'merit', effectiveDate, proposed: { base_pay: { amount: decimal(pay.cents), payUnit: pay.payUnit } } });
  if (validated.findings.some(finding => finding.severity === 'error')) return;
  const movement = await insertMovement(ctx, { id: story.id(`relationships-core:pay-change:${relationship.key}`), subject, type: 'pay_change', reasonCode: 'merit', effectiveDate, validated });
  await applyMovement(ctx, movement, subject);
}

function contractTerms(relationship: DemoRelationship): ContractTermsInput {
  if (relationship.endReason === 'end_of_term' && relationship.end !== null) return { contractType: 'fixed_term', plannedEnd: relationship.end };
  return { contractType: 'indefinite' };
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const formats = Object.fromEntries(story.legalEntities.flatMap(entity => (FORMATS[entity.key] ? [[entity.id, FORMATS[entity.key]!]] : [])));
    await storeSetting(ctx, registrationFormatsSetting, formats);
    await storeSetting(ctx, termEndingLeadDaysSetting, 180);
    // The intern's school and the apprentice's training entity, named on their contract terms.
    await seedExternalParties(ctx, story);
    for (const relationship of story.relationships) {
      if (!seeded(relationship, story.anchor)) continue;
      await insertDraft(ctx, {
        id: relationship.id,
        movementId: story.id(`relationships-core:hire:${relationship.key}`),
        personId: relationship.personId,
        legalEntityId: relationship.legalEntityId,
        kind: relationship.kind,
        start: relationship.start,
        contractTerms: withPackCategory(story, relationship, contractTerms(relationship)),
        facts: { ...placementFactsOf(story, relationship), ...basePayOf(story, relationship) },
        workEmail: relationship.workEmail,
      });
      if (relationship.draft) continue;
      await confirmDraft(ctx, await findRelationship(ctx, relationship.id), {});
      if (RAISED.includes(relationship.key)) await raise(ctx, story, relationship);
    }
    // The contractor and the external workers, with their coordinators hired above.
    await seedEngagements(ctx, story);
  },
};
