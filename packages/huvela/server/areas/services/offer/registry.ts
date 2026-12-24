/**
 * The three registries of the `offer` group, filled from composition files at boot (ADR 0090):
 *
 * - `registerService(def)`: a **Linked Service**, declared by the area that owns the process. It
 *   names the route that starts it and who may open it, and creates no record here. HR's overlay
 *   may hide, re-label, re-order, feature or narrow it, never change its route, fulfilment or
 *   openers.
 * - `registerRequestSource(def)`: an area's read of a person's own open and closed requests, merged
 *   into My requests. Every row says whether it is restricted; a source that answers a row without
 *   it is refused for that read.
 * - `registerRelatedRecordKind(def)`: a kind of another area's record a Service Request may link to
 *   (an agent acts in the owning area and links the result; read by the requests group).
 *
 * Registering the same definition again does nothing; another definition under a taken key is
 * refused. Each registration returns its unregistration, for tests.
 */
import type { PermissionCode } from '@imans/app-kit';
import type { Context, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { NavText } from '../../../kernel/nav';
import type { Instant } from '../../../kernel/time';
import {
  FULFILMENTS, type Fulfilment, LABEL_LOCALES, type LabelLocale, OPENERS, type Opener, type RequestScope, type RequestState, SERVICE_CATEGORIES, SERVICE_STAGES,
  type ServiceCategory, type ServiceStage,
} from './domain/catalog';

/** Per data locale, the Service's name and then the words people search with. */
export type SearchTerms = Readonly<Record<LabelLocale, readonly [string, ...string[]]>>;

/** `<module folder>.<snake_case>`. */
const KEY = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.[a-z][a-z0-9_]*$/;
const OWNER = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const ROUTE = /^\/huvela(?:\/[\w\-.~]*)*(?:\?[\w\-.~=&%]*)?$/;

/** What the catalogue knows about the person a Service is offered to, for an owner's own check. */
export interface ServiceViewerFacts {
  readonly personId: Id;
  /** The relationships considered: the one asked for, or every one in force today. */
  readonly relationshipIds: readonly Id[];
  readonly stage: ServiceStage;
  readonly manages: boolean;
}

/** A Linked Service, as its owner declares it. */
export interface LinkedServiceDefinition {
  /** `<owner folder>.<snake_case>`, such as `time-off.request`. */
  readonly key: string;
  /** The owning module's folder. */
  readonly owner: string;
  readonly fulfilment: Fulfilment;
  /** The name a person reads; a key of the owner's (or this group's) locale file. */
  readonly labelKey: string;
  /** One line saying what it does. */
  readonly summaryKey: string;
  /**
   * What search matches, per data locale (`keywords`): the Service's name first, as the
   * search result shows it, then the words people search with. Search runs on the server, which
   * reads no UI copy, so these words are declared here; the catalogue itself shows `labelKey`.
   */
  readonly searchTerms: SearchTerms;
  readonly category: ServiceCategory;
  /** The page that starts it, a path under `/huvela`. */
  readonly route: string;
  /** Who may open it (`self`: anyone it applies to; `manager`: who manages someone today). */
  readonly openers: readonly Opener[];
  /** A Host Permission the viewer must hold, usually the one the owner's page asks for. */
  readonly permission?: PermissionCode;
  /** The Actor Stages it is open in; `worker` only unless the owner opens it to former workers. */
  readonly stages?: readonly ServiceStage[];
  /** The owner's own condition (a policy assigned, a document to read); the catalogue asks it last. */
  readonly available?: (ctx: OperationContext, viewer: ServiceViewerFacts) => boolean | Promise<boolean>;
  /** The key of the Desk Service this replaces now that its owner exists; settings offers to retire it. */
  readonly replaces?: string;
}

/** A registered Linked Service, checked, with its stages filled in and its registration order. */
export interface LinkedService extends Omit<LinkedServiceDefinition, 'stages'> {
  readonly stages: readonly ServiceStage[];
  readonly position: number;
}

/** One request of the person, as a source answers it. */
export interface RequestSourceRow {
  /** The source's own id of the record. */
  readonly id: string;
  /** The number the person quotes, when the record has one (a Protocol Number). */
  readonly reference?: string | null;
  /** What the record is, in the source's snake_case (`absence_request`). */
  readonly kind: string;
  /** The record's own text, or a key of the source's locale file with its parameters. */
  readonly title: NavText;
  readonly state: RequestState;
  readonly waitingForYou: boolean;
  /** A restricted record shows only "Confidential request" and its reference; required. */
  readonly restricted: boolean;
  /** Where the person opens it, a path under `/huvela`. */
  readonly to: string;
  readonly updatedAt: Instant;
}

/** What a source is asked: the person's rows in a scope, updated at or before `until`, newest first. */
export interface RequestSourceRequest {
  readonly scope: RequestScope;
  /** `null` for the first page. */
  readonly until: Instant | null;
  /** The most rows read; more is harmless, they are cut. */
  readonly limit: number;
}

export interface RequestSourceDefinition {
  /** `<module folder>.<snake_case>`, such as `time-off.requests`. */
  readonly id: string;
  /** The source's name beside each of its rows, a key of the source's locale file. */
  readonly labelKey: string;
  /** A Host Permission the viewer must hold for the source to be asked. */
  readonly permission?: PermissionCode;
  /**
   * The viewer's own requests. `ctx` is outside any transaction: call the module's own query,
   * which opens its read and applies its own visibility.
   */
  listMine(ctx: Context, request: RequestSourceRequest): readonly RequestSourceRow[] | Promise<readonly RequestSourceRow[]>;
  /** The person's requests as a Desk Agent may see them, for the requester panel. */
  listForAgent?(ctx: Context, input: { readonly personId: Id }): readonly RequestSourceRow[] | Promise<readonly RequestSourceRow[]>;
}

export interface RelatedRecordKindDefinition {
  /** `<owner folder>.<snake_case>`, such as `people.movement`. */
  readonly key: string;
  readonly owner: string;
  readonly labelKey: string;
  /** The record as the viewer may see it, or `null` when they may not (it is then shown as a hidden link). */
  resolve(ctx: OperationContext, input: { readonly id: string }): Promise<{ readonly title: string; readonly href: string } | null>;
}

const services = new Map<string, LinkedService>();
const definitions = new Map<string, LinkedServiceDefinition>();
const sources = new Map<string, RequestSourceDefinition>();
const relatedKinds = new Map<string, RelatedRecordKindDefinition>();
let registered = 0;

function checkKey(what: string, key: string): void {
  if (!KEY.test(key)) throw new TypeError(`${what} key ${key} must be <module folder>.<snake_case>`);
}

function checkService(def: LinkedServiceDefinition): readonly ServiceStage[] {
  checkKey('Linked Service', def.key);
  if (!OWNER.test(def.owner) || !def.key.startsWith(`${def.owner}.`)) throw new TypeError(`Linked Service ${def.key}: the key starts with its owner's folder, not "${def.owner}"`);
  if (!(FULFILMENTS as readonly string[]).includes(def.fulfilment)) throw new TypeError(`Linked Service ${def.key}: unknown fulfilment ${def.fulfilment}`);
  if (!(SERVICE_CATEGORIES as readonly string[]).includes(def.category)) throw new TypeError(`Linked Service ${def.key}: unknown category ${def.category}`);
  if (!ROUTE.test(def.route) || def.route.includes('//')) throw new TypeError(`Linked Service ${def.key}: the route ${def.route} is not a path under /huvela`);
  if (def.labelKey.trim() === '' || def.summaryKey.trim() === '') throw new TypeError(`Linked Service ${def.key}: a label and a summary are required`);
  for (const locale of LABEL_LOCALES) {
    const terms = def.searchTerms[locale];
    if (!terms || terms.length === 0 || terms.some(term => term.trim() === '')) throw new TypeError(`Linked Service ${def.key}: search terms for ${locale} start with its name`);
  }
  if (def.openers.length === 0 || !def.openers.every(item => (OPENERS as readonly string[]).includes(item))) throw new TypeError(`Linked Service ${def.key}: openers are self or manager`);
  const stages: readonly string[] = def.stages ?? ['worker'];
  if (stages.length === 0 || !stages.every(item => (SERVICE_STAGES as readonly string[]).includes(item))) {
    throw new TypeError(`Linked Service ${def.key}: stages are worker and former (the catalogue is not open before the first day)`);
  }
  return Object.freeze(SERVICE_STAGES.filter(item => stages.includes(item)));
}

/** Adds a Linked Service to the catalogue. Called from the owner's (or the composition root's) composition file. */
export function registerService(def: LinkedServiceDefinition): () => void {
  const stages = checkService(def);
  const taken = definitions.get(def.key);
  if (taken && taken !== def) throw new Error(`Linked Service ${def.key} is registered twice`);
  if (!taken) {
    definitions.set(def.key, def);
    services.set(def.key, Object.freeze({ ...def, stages, position: registered++ }));
  }
  return () => {
    if (definitions.get(def.key) !== def) return;
    definitions.delete(def.key);
    services.delete(def.key);
  };
}

/** Every registered Linked Service, in registration order. */
export function linkedServices(): readonly LinkedService[] {
  return [...services.values()].sort((a, b) => a.position - b.position);
}

export function linkedService(key: string): LinkedService | null {
  return services.get(key) ?? null;
}

/** Adds a source to My requests. Called once from the owning module's composition file. */
export function registerRequestSource(def: RequestSourceDefinition): () => void {
  checkKey('Request source', def.id);
  if (def.labelKey.trim() === '') throw new TypeError(`Request source ${def.id}: a label is required`);
  const taken = sources.get(def.id);
  if (taken && taken !== def) throw new Error(`Request source ${def.id} is registered twice`);
  sources.set(def.id, def);
  return () => {
    if (sources.get(def.id) === def) sources.delete(def.id);
  };
}

/** Every registered request source, in registration order. */
export function requestSources(): readonly RequestSourceDefinition[] {
  return [...sources.values()];
}

/** Adds a kind of record a Service Request may link to. Called from the owner's composition file. */
export function registerRelatedRecordKind(def: RelatedRecordKindDefinition): () => void {
  checkKey('Related record kind', def.key);
  if (!OWNER.test(def.owner) || !def.key.startsWith(`${def.owner}.`)) throw new TypeError(`Related record kind ${def.key}: the key starts with its owner's folder`);
  const taken = relatedKinds.get(def.key);
  if (taken && taken !== def) throw new Error(`Related record kind ${def.key} is registered twice`);
  relatedKinds.set(def.key, def);
  return () => {
    if (relatedKinds.get(def.key) === def) relatedKinds.delete(def.key);
  };
}

/** A registered related record kind, or `null`. */
export function relatedRecordKind(key: string): RelatedRecordKindDefinition | null {
  return relatedKinds.get(key) ?? null;
}
