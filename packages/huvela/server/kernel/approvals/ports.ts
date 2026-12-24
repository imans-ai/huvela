/**
 * What the approvals module offers other code to plug into it (ADR 0007).
 *
 * - **Request Types**, declared by the area that owns the request (`defineRequestType`) and
 *   registered from its composition file (`registerRequestType`): the subject kind, the typed facts
 *   conditions and scopes may use, the default Approval Route in code, whether the subject is a
 *   batch of Employment Relationships, the exclusions it declares (the subject's line manager, and
 *   the persons it computes from the subject and revision), and `onResolved`, run in the
 *   deciding transaction whenever the case closes or is returned. The area keeps its own request,
 *   states and effects; it never computes an approver.
 * - **Required stages**: a Country Pack registers the stages it requires for a Request Type
 *   (`registerRequiredStage`, from a composition file); a route that drops or changes one is
 *   refused when published, and such a stage is never decided under the sole-authority exception.
 */
import type { CommandContext, OperationContext } from '../http';
import type { Id } from '../ids';
import { type FactType, type Facts, type RequiredStage, type RouteDefinition, checkRoute } from './domain/routes';

/** The record an Approval Case is about, with the anchors that keep access and the trail plain SQL. */
export interface CaseSubject {
  /** A registered subject kind (`people_movement`). */
  readonly kind: string;
  readonly id: Id;
  readonly personId?: Id | null;
  readonly relationshipId?: Id | null;
  readonly legalEntityId?: Id | null;
}

/** What `onResolved` is told. */
export interface Resolution {
  readonly caseId: Id;
  readonly requestType: string;
  readonly subject: CaseSubject;
  readonly members: readonly Id[] | null;
  /** The area's revision the decisions were about. */
  readonly revision: string;
  readonly facts: Facts;
  /** `approved` and `rejected` are final; `returned` waits for a new revision; the rest close the case undecided. */
  readonly state: 'approved' | 'rejected' | 'returned' | 'withdrawn' | 'expired' | 'cancelled';
}

export interface RequestTypeDefinition {
  /** `<module>.<snake_case>`: `people.job_change`. */
  readonly key: string;
  /** Copy key of the type's name. */
  readonly labelKey: string;
  /** The registered subject kind of the area's request record. */
  readonly subjectKind: string;
  /** The typed facts the area exports for conditions and scopes. */
  readonly facts: Readonly<Record<string, FactType>>;
  /** Display copy for the case trail, separate from the values used in routing. */
  readonly presentFacts?: (ctx: OperationContext, facts: Facts) => Promise<Readonly<Record<string, string | readonly string[] | null>>>;
  readonly defaultRoute: RouteDefinition;
  /** The subject is a set of Employment Relationships (a Movement Batch): one case, one route, one set of decisions. */
  readonly batch?: boolean;
  /** The subject's line manager never decides (a Personal Data Change Request). */
  readonly excludeLineManager?: boolean;
  /**
   * The persons who may never decide a case of this type, computed from its subject and revision
   * (the preparers of a payroll run's revision). Asked when a case opens or is amended, stored on
   * the case with the persons `openCase` names, and asked again whenever a stage is resolved and at
   * every decision, so a person it adds later is refused even if a step already names them. It
   * reads; it never writes.
   */
  readonly excludedPersons?: (ctx: OperationContext, input: { readonly subject: CaseSubject; readonly revision: string }) => Promise<readonly Id[]> | readonly Id[];
  /** Whether the sole-authority exception may apply. Default true; never for a change request about oneself. */
  readonly soleAuthority?: boolean;
  /** Only a demo Organization may open cases of this type. */
  readonly demoOnly?: boolean;
  /** The area's page for the request, shown beside the decision panel. */
  readonly link?: (subject: CaseSubject) => string | null;
  /**
   * Run inside the deciding transaction when the case closes or is returned: the area applies its
   * effect or moves its own state. A throw rolls the decision back.
   */
  onResolved(ctx: CommandContext, resolution: Resolution): Promise<void>;
}

export type RequestType = Readonly<RequestTypeDefinition> & { readonly declared: true };

const KEY = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
const COPY_KEY = /^huvela\.[a-z0-9_.-]+$/;

/** Declares a Request Type; refuses a malformed key or copy key and a default route that does not check. */
export function defineRequestType(definition: RequestTypeDefinition): RequestType {
  if (!KEY.test(definition.key)) throw new TypeError(`A Request Type is named <module>.<snake_case>, not "${definition.key}"`);
  if (!COPY_KEY.test(definition.labelKey)) throw new TypeError(`Request Type ${definition.key}: "${definition.labelKey}" is not an huvela.* copy key`);
  const problems = checkRoute(definition.defaultRoute, { facts: definition.facts, requiredStages: [] });
  if (problems.length > 0) throw new TypeError(`Request Type ${definition.key}: the default route has problems: ${problems.map(problem => `${problem.rule} at ${problem.path.join('.')}`).join(', ')}`);
  return Object.freeze({ ...definition, declared: true as const });
}

const types = new Map<string, RequestType>();
const required = new Map<string, RequiredStage[]>();

/**
 * Registers a Request Type so cases of it can be opened; called from the owning area's composition
 * file. Registering the same key again replaces it. Returns the unregistration, for tests.
 */
export function registerRequestType(type: RequestType): () => void {
  if (type.declared !== true) throw new TypeError('A Request Type is declared with defineRequestType');
  types.set(type.key, type);
  return () => {
    if (types.get(type.key) === type) types.delete(type.key);
  };
}

/** The registered Request Type of a key, if any. */
export function requestType(key: string): RequestType | undefined {
  return types.get(key);
}

/** Every registered Request Type, by key. */
export function requestTypes(): RequestType[] {
  return [...types.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** Registers a stage a Country Pack requires for a Request Type. Returns the unregistration, for tests. */
export function registerRequiredStage(stage: RequiredStage): () => void {
  const list = required.get(stage.requestType) ?? [];
  const kept = list.filter(item => !(item.pack === stage.pack && item.stage.key === stage.stage.key));
  required.set(stage.requestType, [...kept, stage]);
  return () => {
    required.set(stage.requestType, (required.get(stage.requestType) ?? []).filter(item => item !== stage));
  };
}

/** The stages Country Packs require for a Request Type. */
export function requiredStagesOf(requestTypeKey: string): readonly RequiredStage[] {
  return required.get(requestTypeKey) ?? [];
}
