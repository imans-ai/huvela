/**
 * Before and after of a Movement in words, for the Movement form and the Movement page: each
 * previewed field gets the copy key of its name, and its value is put into words the client shows
 * as they come. A unit, a Job, a Cost Centre, an Establishment or a Work Location by the name it
 * had on the day (the day before the effective date for "before", the effective date for "after");
 * a manager, a Dotted-line Manager or a Contract Coordinator by their Person's everyday name; an
 * External Party by its name; a code (a status, a contract type, a work arrangement, a reporting
 * mode) by a copy key; a date as a date the client formats. A record that no longer exists says so;
 * an id is never shown.
 *
 * The people area's own groups are put into words here, as the career history puts its lanes
 * (`history/lanes.ts`). A group another area registers is shown by the field names and codes this
 * file knows of it, and otherwise by its plain values.
 */
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { CONTRACT_TERMS_GROUP, STATUS_GROUP } from '../../relationships/core/fact-groups';
import type { RelationshipKind } from '../../relationships/core/domain/traits';
import { contractTypesOf, relationshipPortFor } from '../../relationships/core/serving';
import { partyNames } from '../../relationships/external/parties';
import { ASSIGNMENT_GROUP, COST_ALLOCATION_GROUP, REPORTING_LINE_GROUP, WORK_SETTING_GROUP } from '../../relationships/placement/fact-groups';
import { type Labels, type PlacementRef, placementLabels } from '../../relationships/placement/reads';

/** A piece of a value in words: a name the server has, a copy key with its parameters, or a date the client formats. */
export type PreviewWord
  = | { readonly text: string }
    | { readonly key: string; readonly params?: Readonly<Record<string, string | number>> }
    | { readonly date: LocalDate };

/** One previewed field in words. `labelKey` is `null` for a field of a group this file does not know. */
export interface FieldWords {
  readonly labelKey: string | null;
  /** `null` when the value is empty. */
  readonly before: readonly PreviewWord[] | null;
  readonly after: readonly PreviewWord[] | null;
}

/** What the words of a Movement's fields are read against. */
export interface WordsSubject {
  readonly country: string;
  readonly kind: RelationshipKind;
}

const KEY = 'huvela.people.movements_engine.preview.fields';
const PLACEMENT = 'huvela.people.relationships_placement';

/** The copy key of each field's name, by group. */
const FIELD_KEYS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  [STATUS_GROUP]: { status: `${KEY}.status` },
  [CONTRACT_TERMS_GROUP]: {
    workerCategory: `${KEY}.worker_category`,
    contractType: `${KEY}.contract_type`,
    contractSubtype: `${KEY}.contract_subtype`,
    plannedEnd: `${KEY}.planned_end`,
    weeklyHours: `${KEY}.weekly_hours`,
    fullTimeEquivalent: `${KEY}.full_time_equivalent`,
    externalPartyId: `${KEY}.external_party`,
    supervisorPartyId: `${KEY}.supervisor`,
    coordinatorRelationshipId: `${KEY}.coordinator`,
  },
  [WORK_SETTING_GROUP]: { establishmentId: `${KEY}.establishment`, workLocationId: `${KEY}.work_location`, arrangement: `${KEY}.arrangement` },
  [ASSIGNMENT_GROUP]: { unitId: `${KEY}.unit`, jobId: `${KEY}.job`, functionJobId: `${KEY}.function` },
  [COST_ALLOCATION_GROUP]: { shares: `${KEY}.shares` },
  [REPORTING_LINE_GROUP]: { mode: `${KEY}.mode`, managerRelationshipId: `${KEY}.manager`, dottedLineIds: `${KEY}.dotted_lines` },
  // Groups other areas register, by the fields their previews name.
  'base_pay': { amount: `${KEY}.amount`, payUnit: `${KEY}.pay_unit`, unitDescription: `${KEY}.unit_description` },
  'worktime.arrangement': { controlMode: `${KEY}.control_mode`, anchorDate: `${KEY}.anchor_date`, timeZone: `${KEY}.time_zone`, controlBasis: `${KEY}.control_basis` },
};

/** Codes of other areas' groups that have copy of their own. */
const CODE_KEYS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'base_pay': { payUnit: 'huvela.pay.base.units' },
  'worktime.arrangement': { controlMode: 'huvela.worktime.arrangements.control_modes' },
};

const CODE = /^[a-z][a-z0-9_]*$/;

const isEmpty = (value: unknown) => value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
const idOf = (value: unknown): Id | null => (typeof value === 'string' && value !== '' ? value as Id : null);
const idsOf = (value: unknown): Id[] => (Array.isArray(value) ? value.map(idOf).filter((id): id is Id => id !== null) : []);
const gone: PreviewWord = { key: `${PLACEMENT}.gone` };
const named = (ref: PlacementRef | undefined): PreviewWord => (ref?.label ? { text: ref.label } : ref?.code ? { text: ref.code } : gone);
const percent = (share: string) => `${Math.round(Number(share) * 1000) / 10}%`;

/** A value no rule of this file names: a date, a word, or nothing a person reads (an object). */
function plainWords(value: unknown): PreviewWord[] {
  if (typeof value === 'boolean' || typeof value === 'number') return [{ text: String(value) }];
  if (typeof value !== 'string') return [];
  return LocalDate.is(value) ? [{ date: value }] : [{ text: value }];
}

/** The words of one value of one field, read as of `on`. */
class Describer {
  private readonly ctx: OperationContext;
  private readonly subject: WordsSubject;
  private readonly labels: Labels;
  private parties: ReadonlyMap<Id, { name: string }> | null = null;

  constructor(ctx: OperationContext, subject: WordsSubject) {
    this.ctx = ctx;
    this.subject = subject;
    this.labels = placementLabels(ctx);
  }

  private async party(id: Id, all: readonly Id[]): Promise<PreviewWord> {
    this.parties ??= await partyNames(this.ctx, all);
    const found = this.parties.get(id);
    return found ? { text: found.name } : gone;
  }

  private contractLabel(field: 'workerCategory' | 'contractType' | 'contractSubtype', value: string, on: LocalDate, subtype: string | null): PreviewWord {
    try {
      const { port } = relationshipPortFor(this.subject.country, on);
      if (field === 'workerCategory') {
        const category = port.categories.find(item => item.code === value);
        return category ? { key: category.labelKey } : { text: value };
      }
      const rules = contractTypesOf(port, this.subject.kind);
      const rule = field === 'contractType'
        ? rules.find(item => item.type === value && item.subtype === subtype) ?? rules.find(item => item.type === value)
        : rules.find(item => item.subtype === value);
      return rule ? { key: rule.labelKey } : { text: value };
    }
    catch {
      // No pack serves the country here (a test without composition): the code stands.
      return { text: value };
    }
  }

  async words(code: string, field: string, value: unknown, on: LocalDate, whole: Readonly<Record<string, unknown>>, parties: readonly Id[]): Promise<PreviewWord[] | null> {
    if (isEmpty(value)) return null;
    const id = idOf(value);
    switch (`${code}:${field}`) {
      case `${STATUS_GROUP}:status`:
        return [{ key: `huvela.people.relationships_core.states.${String(value)}` }];
      case `${CONTRACT_TERMS_GROUP}:workerCategory`:
      case `${CONTRACT_TERMS_GROUP}:contractType`:
      case `${CONTRACT_TERMS_GROUP}:contractSubtype`:
        return [this.contractLabel(field as 'workerCategory' | 'contractType' | 'contractSubtype', String(value), on, typeof whole.contractSubtype === 'string' ? whole.contractSubtype : null)];
      case `${CONTRACT_TERMS_GROUP}:weeklyHours`:
        return [{ key: 'huvela.people.relationships_core.hours_per_week', params: { hours: String(value) } }];
      case `${CONTRACT_TERMS_GROUP}:externalPartyId`:
      case `${CONTRACT_TERMS_GROUP}:supervisorPartyId`:
        return id ? [await this.party(id, parties)] : null;
      case `${CONTRACT_TERMS_GROUP}:coordinatorRelationshipId`:
      case `${REPORTING_LINE_GROUP}:managerRelationshipId`:
        return id ? [named((await this.labels.relationships([id])).get(id))] : null;
      case `${WORK_SETTING_GROUP}:establishmentId`:
        return id ? [named(await this.labels.establishment(id))] : null;
      case `${WORK_SETTING_GROUP}:workLocationId`:
        return id ? [named(await this.labels.workLocation(id))] : null;
      case `${WORK_SETTING_GROUP}:arrangement`:
        return [{ key: `${PLACEMENT}.arrangements.${String(value)}` }];
      case `${ASSIGNMENT_GROUP}:unitId`:
        return id ? [named(await this.labels.unit(on, id))] : null;
      case `${ASSIGNMENT_GROUP}:jobId`:
      case `${ASSIGNMENT_GROUP}:functionJobId`:
        return id ? [named(await this.labels.job(on, id))] : null;
      case `${COST_ALLOCATION_GROUP}:shares`: {
        const out: PreviewWord[] = [];
        for (const share of Array.isArray(value) ? value as { costCentreId?: unknown; share?: unknown }[] : []) {
          const centreId = idOf(share.costCentreId);
          const centre = centreId ? named(await this.labels.costCentre(on, centreId)) : gone;
          out.push({ key: `${PLACEMENT}.lines.share`, params: { centre: 'text' in centre ? centre.text : '—', share: percent(String(share.share ?? '0')) } });
        }
        return out;
      }
      case `${REPORTING_LINE_GROUP}:mode`:
        return [{ key: `${PLACEMENT}.modes.${String(value)}` }];
      case `${REPORTING_LINE_GROUP}:dottedLineIds`: {
        const ids = idsOf(value);
        const refs = await this.labels.relationships(ids);
        return ids.map(item => named(refs.get(item)));
      }
      default:
        break;
    }
    const codes = CODE_KEYS[code]?.[field];
    if (codes && typeof value === 'string' && CODE.test(value)) return [{ key: `${codes}.${value}` }];
    const plain = plainWords(value);
    return plain.length > 0 ? plain : null;
  }
}

/**
 * The words of each previewed field of each group a Movement carries, in the order given: "before"
 * as of the day before `effectiveDate`, "after" as of it.
 */
export async function previewWords(
  ctx: OperationContext,
  input: {
    subject: WordsSubject;
    effectiveDate: LocalDate;
    groups: readonly { code: string; before: unknown; after: unknown; entries: readonly { field: string; before: unknown; after: unknown }[] }[];
  },
): Promise<FieldWords[][]> {
  const describer = new Describer(ctx, input.subject);
  const dayBefore = LocalDate.addDays(input.effectiveDate, -1);
  const record = (value: unknown): Readonly<Record<string, unknown>> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});
  const parties = input.groups
    .filter(group => group.code === CONTRACT_TERMS_GROUP)
    .flatMap(group => group.entries.filter(entry => entry.field === 'externalPartyId' || entry.field === 'supervisorPartyId').flatMap(entry => [idOf(entry.before), idOf(entry.after)]))
    .filter((id): id is Id => id !== null);
  const out: FieldWords[][] = [];
  for (const group of input.groups) {
    const fields: FieldWords[] = [];
    for (const entry of group.entries) {
      fields.push({
        labelKey: FIELD_KEYS[group.code]?.[entry.field] ?? null,
        before: await describer.words(group.code, entry.field, entry.before, dayBefore, record(group.before), parties),
        after: await describer.words(group.code, entry.field, entry.after, input.effectiveDate, record(group.after), parties),
      });
    }
    out.push(fields);
  }
  return out;
}
