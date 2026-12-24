/**
 * What the engine group declares for other modules (ADR 0080):
 *
 * - **Journey Actions**: `registerJourneyAction({ key, owner, statutory, params, start, status,
 *   reverse })`, from the owning module's composition file. `start` prepares or links the owner's
 *   per-record work (a Provision line, a filing to prepare) and returns a reference; it never
 *   grants access or transmits by itself. `status` is asked when the Task is completed and when a
 *   Journey is read; `reverse` when a Journey is cancelled. Registering an action also registers
 *   its key as a record kind of the `tasks` kernel, so the Item's Task is completed by evidence `{
 *   kind: 'record', recordKind: key, ref }` and the kernel asks `status` whether the record is
 *   done.
 * - **The catalogue**: the action keys a template may name. A template naming a key outside it is
 *   refused at publication; a catalogued key nobody registered yet shows "not supported in this
 *   installation" and its Item completes by confirmation. A registered key outside the catalogue
 *   joins it.
 * - **Collection Sections, kit items, protection sources and Holdings sources**: the registries the
 *   hiring and offboarding groups read (`registerCollectionSection`, `registerKitItem`,
 *   `registerProtectionSource`, `registerHoldingsSource`), from composition files only. This group
 *   reads the Holdings sources (`holdings`); the others are read by the groups that own those flows.
 * - **The pack port `journeys.blocks`**: the Pack Block of a kind for a relationship kind and
 *   Worker Category. A pack without an implementation contributes an empty block.
 *
 * Every registration returns its unregistration, for tests.
 */
import type { DataClass } from '../../../kernel/access';
import { definePort } from '../../../kernel/country';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { RelationshipKind } from '../../../kernel/people-port';
import type { HoldingsSourceDefinition, JourneyActionDefinition } from '../../../kernel/tasks';
import type { LocalDate } from '../../../kernel/time';
import type { JourneyKind, PackBlock } from './domain/model';
import { bindRecordKind } from './evidence/registration';

export type { PackBlock, PackItem } from './domain/model';
export type { Holding, HoldingAction, HoldingsSourceDefinition, JourneyActionDefinition, JourneyActionReversal, JourneyActionStart, JourneyActionStatus } from '../../../kernel/tasks';

/** A Journey Action key: `<module folder>.<snake_case>`. */
const ACTION_KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
const REGISTRY_KEY = ACTION_KEY;

/** The known Journey Action keys and their class. */
export const JOURNEY_ACTION_CATALOGUE: Readonly<Record<string, { readonly owner: string; readonly statutory: boolean }>> = Object.freeze({
  'journeys.policy_acceptances': { owner: 'journeys', statutory: false },
  'journeys.first_day_brief': { owner: 'journeys', statutory: false },
  'journeys.choose_buddy': { owner: 'journeys', statutory: false },
  'journeys.check_in': { owner: 'journeys', statutory: false },
  'journeys.communication': { owner: 'journeys', statutory: true },
  'journeys.holdings_review': { owner: 'journeys', statutory: false },
  'journeys.handover': { owner: 'journeys', statutory: false },
  'journeys.exit_conversation': { owner: 'journeys', statutory: false },
  'journeys.document_delivery': { owner: 'journeys', statutory: true },
  'journeys.alumni_invitation': { owner: 'journeys', statutory: false },
  'assets.provide_equipment': { owner: 'assets', statutory: false },
  'assets.provide_work_access': { owner: 'assets', statutory: false },
  'assets.reconcile_kit': { owner: 'assets', statutory: false },
  'assets.collect_returns': { owner: 'assets', statutory: false },
  'assets.revoke_work_access': { owner: 'assets', statutory: false },
  'payroll.admission_filing': { owner: 'payroll', statutory: true },
  'payroll.termination_settlement': { owner: 'payroll', statutory: true },
  'payroll.termination_filing': { owner: 'payroll', statutory: true },
  'benefits.enrol': { owner: 'benefits', statutory: false },
  'benefits.end': { owner: 'benefits', statutory: false },
  'time-off.settlement': { owner: 'time-off', statutory: true },
  'worktime.schedule_assigned': { owner: 'worktime', statutory: true },
  'worktime.close_timesheet': { owner: 'worktime', statutory: true },
  'occupational-health.admission_exam': { owner: 'occupational-health', statutory: true },
  'occupational-health.termination_exam': { owner: 'occupational-health', statutory: true },
  'occupational-health.return_exam': { owner: 'occupational-health', statutory: true },
  'occupational-health.risk_change_exam': { owner: 'occupational-health', statutory: true },
  'occupational-health.adaptation_plan': { owner: 'occupational-health', statutory: false },
  'safety.requirements_check': { owner: 'safety', statutory: true },
  'safety.collect_equipment': { owner: 'safety', statutory: false },
  'learning.required_training': { owner: 'learning', statutory: true },
  'learning.assign_path': { owner: 'learning', statutory: false },
});

const actions = new Map<string, JourneyActionDefinition>();

/**
 * Registers a Journey Action, from its owner's composition file: the key must start with the
 * owner's folder; a catalogued key keeps the catalogue's class. Its key becomes a record kind of
 * the `tasks` kernel answered by `status`.
 */
export function registerJourneyAction(action: JourneyActionDefinition): () => void {
  if (!ACTION_KEY.test(action.key) || action.key.split('.')[0] !== action.owner) {
    throw new TypeError(`A Journey Action key is <owner folder>.<snake_case>, not "${action.key}" for ${action.owner}`);
  }
  const known = JOURNEY_ACTION_CATALOGUE[action.key];
  if (known && known.statutory !== action.statutory) throw new TypeError(`The Journey Action ${action.key} is ${known.statutory ? '' : 'not '}statutory in the catalogue`);
  if (actions.has(action.key)) throw new TypeError(`The Journey Action ${action.key} is already registered`);
  const undoRecord = bindRecordKind(action.key, async (ctx, question) => {
    const status = await action.status(ctx, question.ref);
    return status === 'done' ? { ready: true } : { ready: false, rule: 'evidence_not_ready' };
  });
  actions.set(action.key, action);
  return () => {
    if (actions.get(action.key) === action) {
      actions.delete(action.key);
      undoRecord();
    }
  };
}

/** The registered provider of an action key, if any. */
export const journeyAction = (key: string): JourneyActionDefinition | undefined => actions.get(key);

/** What the catalogue (and the registered actions) say of a key: its class, or `null` when unknown. */
export function catalogueEntry(key: string): { readonly statutory: boolean; readonly provided: boolean } | null {
  const registered = actions.get(key);
  if (registered) return { statutory: registered.statutory, provided: true };
  const known = JOURNEY_ACTION_CATALOGUE[key];
  return known ? { statutory: known.statutory, provided: false } : null;
}

/** Every known key with its owner, class and whether it is provided here, for the editor. */
export function actionCatalogue(): readonly { readonly key: string; readonly owner: string; readonly statutory: boolean; readonly provided: boolean }[] {
  const keys = [...new Set([...Object.keys(JOURNEY_ACTION_CATALOGUE), ...actions.keys()])].sort();
  return keys.map((key) => {
    const registered = actions.get(key);
    const known = JOURNEY_ACTION_CATALOGUE[key];
    return { key, owner: registered?.owner ?? known!.owner, statutory: registered?.statutory ?? known!.statutory, provided: registered !== undefined };
  });
}

/**
 * One field a Collection Section asks: the hiring form draws it and checks its shape; the owner
 * checks its content when the section is accepted. A `choice` offers `options`, whose copy is
 * `<labelKey>_options.<value>`.
 */
export interface CollectionField {
  readonly key: string;
  readonly labelKey: string;
  readonly type: 'text' | 'email' | 'phone' | 'date' | 'country' | 'choice';
  readonly required: boolean;
  readonly options?: readonly string[];
  readonly max?: number;
}

/** Whom a Collection Section is about: the Person, and the draft relationship once there is one. */
export interface CollectionSubject {
  readonly personId: Id;
  readonly relationshipId: Id | null;
  readonly legalEntityId: Id | null;
}

/** What the owner already holds for a section: values to start from, and whether it is on file (accepted and valid). */
export interface CollectionOnFile {
  readonly values: Readonly<Record<string, string | null>>;
  readonly onFile: boolean;
}

/** A section of the Hiring Case's collection, contributed and judged by the area that owns its data. */
export interface CollectionSectionDefinition {
  readonly key: string;
  readonly owner: string;
  readonly labelKey: string;
  readonly order: number;
  /** The relationship kinds it is asked of; every kind when left out. */
  readonly kinds?: readonly RelationshipKind[];
  readonly dataClass: DataClass;
  /** The fields the hire or HR fills; a section without fields is judged by its owner alone. */
  readonly fields?: readonly CollectionField[];
  /** What the owner holds already; a section on file is not asked again. */
  load?(ctx: OperationContext, subject: CollectionSubject): Promise<CollectionOnFile>;
  /** Applies accepted values through the owner's own command, in the reviewer's transaction; throws its own typed refusal. */
  accept?(ctx: CommandContext, input: CollectionSubject & { readonly values: Readonly<Record<string, string | null>> }): Promise<void>;
}

/** A document of a Hiring Document Kit or of an offboarding. */
export interface KitItemDefinition {
  readonly key: string;
  readonly owner: string;
  readonly labelKey: string;
  readonly journeyKind: JourneyKind;
  readonly documentType: string;
  readonly kinds?: readonly RelationshipKind[];
  /** Who signs on paper besides the subject (a school, a guardian, a training entity); HR records each signature. */
  readonly externalSigners?: readonly ('school' | 'guardian' | 'training_entity')[];
}

/** What a protection source reports about a dismissal. */
export interface ProtectionFinding {
  readonly source: string;
  /** `unknown` when the source cannot say: never read as clear. */
  readonly outcome: 'clear' | 'warn' | 'review' | 'block' | 'unknown';
  readonly code: string;
  /** Dates are optional for a source that already filtered by the assessment window. */
  readonly from?: LocalDate;
  readonly until?: LocalDate | null;
}

/** A source of the Dismissal Assessment. */
export interface ProtectionSourceDefinition {
  readonly key: string;
  readonly owner: string;
  assess(ctx: OperationContext, input: { readonly relationshipId: Id; readonly from: LocalDate; readonly until: LocalDate }): Promise<readonly ProtectionFinding[]>;
}

function keyedRegistry<T>(label: string, keyOf: (item: T) => string) {
  const items = new Map<string, T>();
  return {
    register(item: T): () => void {
      const key = keyOf(item);
      if (!REGISTRY_KEY.test(key)) throw new TypeError(`A ${label} key is <module folder>.<snake_case>, not "${key}"`);
      if (items.has(key)) throw new TypeError(`The ${label} ${key} is already registered`);
      items.set(key, item);
      return () => {
        if (items.get(key) === item) items.delete(key);
      };
    },
    list: (): readonly T[] => [...items.values()],
  };
}

const sections = keyedRegistry<CollectionSectionDefinition>('Collection Section', item => item.key);
const kitItems = keyedRegistry<KitItemDefinition>('kit item', item => item.key);
const protectionSources = keyedRegistry<ProtectionSourceDefinition>('protection source', item => item.key);
const holdingsSources = keyedRegistry<HoldingsSourceDefinition>('Holdings source', item => item.kind);

export const registerCollectionSection = (section: CollectionSectionDefinition) => sections.register(section);
/** The Collection Sections, by `order`. */
export const collectionSections = (): readonly CollectionSectionDefinition[] => [...sections.list()].sort((a, b) => a.order - b.order);

export const registerKitItem = (item: KitItemDefinition) => kitItems.register(item);
export const kitItemsOf = (journeyKind: JourneyKind): readonly KitItemDefinition[] => kitItems.list().filter(item => item.journeyKind === journeyKind);

export const registerProtectionSource = (source: ProtectionSourceDefinition) => protectionSources.register(source);
export const registeredProtectionSources = (): readonly ProtectionSourceDefinition[] => protectionSources.list();

export const registerHoldingsSource = (source: HoldingsSourceDefinition) => holdingsSources.register(source);
export const registeredHoldingsSources = (): readonly HoldingsSourceDefinition[] => holdingsSources.list();

/** What the pack is asked for a Pack Block. */
export interface BlockQuestion {
  readonly kind: JourneyKind;
  /** `null` when the relationship's facts are not known on the date (a draft hire). */
  readonly relationshipKind: RelationshipKind | null;
  /** `null` when the Worker Category is not known on the date. */
  readonly workerCategory: string | null;
}

/** The port `journeys.blocks`: the Pack Block per Journey kind, relationship kind and Worker Category. */
export interface JourneyBlocksPort {
  blockFor(question: BlockQuestion): PackBlock;
}

export const journeyBlocksPort = definePort<JourneyBlocksPort>({
  name: 'journeys.blocks',
  statutory: false,
  labelKey: 'huvela.journeys.engine.ports.blocks',
});
