/**
 * The Brazil pack's part of the `people` area's demo. The Persons' CPFs are already recorded under
 * the pack's `cpf` scheme by the persons part, with the story generator's fictional,
 * check-digit-valid numbers, and the Brazilian relationships take the pack's default Tabela 01
 * categories when the core part confirms them (101 for employees, 722 for the officers). What this
 * part adds are the cases whose category is not the default, handed to the core part as contract
 * terms before it drafts them, since an applied hire cannot change afterwards:
 *
 * - the apprentice: category 103 with its training entity and the apprenticeship term, capped at
 *   the two years of CLT art. 428 (the story's span is one day longer);
 * - the intern: category 901 with the school and the internship term;
 * - the recent hire on a 45 + 45 day experience contract: the `trial` subtype, its first 45 days
 *   ending on the story's end date.
 *
 * Codes are checked against the serving pack's categories (Tabela 01) and are left alone for a
 * Legal Entity whose pack does not offer them (the Lisbon entity).
 *
 * The share of the pack's review runs after every other part: a plant operator's contract
 * change (40 weekly hours from twenty days ahead), drafted and submitted to its default route, for
 * which the review asks her Acceptance of the amendment (CLT art. 468); the amendment and its open
 * Acceptance request are the documents kernel's demo, with this Movement as their subject, so once
 * HR approves it the Movement keeps waiting for her. The other two cases of the review need no
 * seed of their own: the transfer to Manaus (the engine's part) is reviewed with the consent of
 * art. 469, given in the documents kernel's demo, and the Acting Manager of Maintenance (the
 * management part) with the substitution-pay warning. Run by the area's `demo.ts` in its fixed
 * order.
 */
import type { DemoRelationship, DemoStory } from '../../../demo';
import { portFor } from '../../../kernel/country';
import type { CommandContext } from '../../../kernel/http';
import { LocalDate } from '../../../kernel/time';
import { submitDraft } from '../movements/engine/engine';
import { subjectOf } from '../movements/engine/rows';
import { CONTRACT_TERMS_GROUP, type ContractTermsInput } from '../relationships/core/fact-groups';
import { insertMovement, validateMovement } from '../relationships/core/movements';
import { factGroup, peopleRelationshipPort } from '../ports';

/** Tabela 01: "Empregado - Aprendiz" and "Estagiário". */
const APPRENTICE = '103';
const INTERN = '901';
/** The experience contract of CLT art. 443 §2 c: at most 90 days (art. 445), one extension (art. 451). */
const TRIAL = 'trial';
/** CLT art. 428 §3: an apprenticeship lasts at most two years. */
const APPRENTICESHIP_MONTHS = 24;

/** The contract terms of a story relationship with the Brazilian category it needs, when its pack offers that category. */
export function withPackCategory(story: DemoStory, relationship: DemoRelationship, terms: ContractTermsInput): ContractTermsInput {
  const entity = story.legalEntities.find(item => item.id === relationship.legalEntityId);
  if (!entity) return terms;
  const port = portFor(entity, peopleRelationshipPort, relationship.start);
  const offered = (code: string) => port.categories.some(category => category.code === code && category.kind === relationship.kind);
  if (relationship.categoryHint === 'apprentice' && offered(APPRENTICE)) {
    const longest = LocalDate.addDays(LocalDate.addMonths(relationship.start, APPRENTICESHIP_MONTHS), -1);
    const plannedEnd = terms.plannedEnd ? LocalDate.min(terms.plannedEnd, longest) : longest;
    return { ...terms, category: APPRENTICE, contractType: 'fixed_term', contractSubtype: 'apprenticeship', plannedEnd, externalPartyId: relationship.externalPartyId };
  }
  if (relationship.kind === 'intern' && offered(INTERN)) {
    return { ...terms, category: INTERN, contractType: 'fixed_term', contractSubtype: 'internship', externalPartyId: relationship.externalPartyId };
  }
  const trial = port.contractTypes.some(rule => rule.type === 'fixed_term' && rule.subtype === TRIAL && rule.kinds.includes(relationship.kind));
  if (relationship.contractHint === 'trial' && trial) return { ...terms, contractType: 'fixed_term', contractSubtype: TRIAL };
  return terms;
}

/** The story's plant operator whose contract change waits for her Acceptance; the documents kernel's demo holds its amendment. */
const PENDING_CHANGE = { relationship: 'relationship:operator-5', movement: 'people-pack-br:pending-contract-change' } as const;

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const relationship = story.relationships.find(item => item.key === PENDING_CHANGE.relationship);
    if (!relationship || !factGroup(CONTRACT_TERMS_GROUP)) return;
    const { subject } = await subjectOf(ctx, relationship.id);
    const effectiveDate = story.date({ days: 20 });
    const proposed = { [CONTRACT_TERMS_GROUP]: { contractType: 'indefinite', weeklyHours: '40' } };
    const validated = await validateMovement(ctx, { subject, type: 'contract_change', effectiveDate, proposed, reasonCode: 'adjustment' });
    if (validated.findings.some(finding => finding.severity === 'error')) return;
    const row = await insertMovement(ctx, { id: story.id(PENDING_CHANGE.movement), subject, type: 'contract_change', reasonCode: 'adjustment', effectiveDate, validated });
    await submitDraft(ctx, row, subject, null);
  },
};
