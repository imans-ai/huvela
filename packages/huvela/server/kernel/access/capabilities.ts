/**
 * How the derived rules (self, reporting line) apply to each capability. A module registers the
 * capabilities it owns under a derived rule from its composition file; an unregistered capability
 * is read under both and written under neither, and the capabilities that need a Grant naming them
 * are reached by no derived rule whatever is registered.
 *
 * Ownership. Every registration names its `owner`, the folder of the registering module
 * (`time-off`, `people`, `documents`). A code has one owner: the module whose Manifest fragment
 * declares the Permission, which by the key grammar is normally the module of the code's resource
 * (`huvela.time_off.request` for `time-off`). The two shared codes, `huvela.self.use` and
 * `huvela.team.use`, belong to `access`, which registers them once with the rules below; an area
 * that needs a self or manager write registers a code of its own instead. Refused at registration:
 * a shared code from any other owner, a code another module already registered, other rules for a
 * code already registered. The boot test (`test/kernel/access/capabilities.test.ts`) composes every
 * module and checks the rest: each owner declares its codes in its Manifest fragment, and each call
 * site names, as a string literal, the module it sits in. There is no union of rules: two modules
 * never widen one code's reach between them.
 *
 * Stages (ADR 0081). A registration may also name the Actor Stages its code is
 * open in (`stages: ['worker', 'former']`); the default is `worker` only, so under `pre_hire` and
 * `former` every code is refused unless its owner opened it. A stage list names only codes that are
 * registered: a code is opened for a stage by its owner when the owner is built (the intranet
 * registers `huvela.intranet.view` for `pre_hire` itself), never ahead of it by this module.
 *
 * Needs. A registration may also say what its code is of no use without, for the profile editor's
 * coherence warning: `needs: { read: 'huvela.x.view', dataClasses: ['compensation'] }`, the
 * capability that reads what this one changes and the Data Classes it opens. The warning only
 * advises; whether a Grant reaches a record is still decided here, by the rule.
 *
 * Released classes (ADR 0174). A registration may release, on the self rule and on the
 * reporting-line rule, classes of the kernel's `RELEASABLE_CLASSES` (`performance`, `development`)
 * beyond the rule's fixed classes: `release: { self: ['performance'], manager: ['performance'] }`
 * lets the person read their released review result and the manager a Result Summary, under that
 * capability only. The owning area narrows the fields by stage in its own query. `talent` and every
 * other class are refused, and so is a class released on a rule the code does not reach.
 *
 * Reach sources (ADR 0071). A row of the Person reach says which source it comes
 * from (`via`, a code `<module folder>.<snake_case>` the contributing area names, such as
 * `recruiting.candidacy`), and a registration may name the sources its code travels through:
 * `travelsVia: ['recruiting.candidacy', 'recruiting.pool_membership']`. A read or a write that
 * names its subject's source reaches only rows whose source the code lists, under every rule; a
 * code that names none travels through the people area's rows (`people.person`) only, which is what
 * every code reached before. So one reach relation serves several capabilities without widening any
 * of them: a recruiter's unit Grant reaches the unit's candidates and none of its employees.
 */
import type { DataClass } from '../../db/schema/columns';
import {
  type CapabilityRules, DEFAULT_CAPABILITY_RULES, type DerivedReach, GRANT_ONLY_CAPABILITIES, RELEASABLE_CLASSES, type ReleasedClasses,
} from './domain/rules';
import { type ActorStage, DEFAULT_STAGES, stageList } from './domain/stage';

/** The module that owns the shared capabilities. */
export const SHARED_CAPABILITY_OWNER = 'access';

/** A capability's derived rules and the Actor Stages it is open in. */
export interface SharedCapability extends CapabilityRules {
  readonly stages: readonly ActorStage[];
}

/**
 * The capabilities every Person and every manager uses, the Host Permissions that open For me and
 * My team, with the reach they had before F2: a person writes their own data under
 * `huvela.self.use` (the Personal Data Change Request) and no reporting line reaches it;
 * `huvela.team.use` is read under both derived rules and written under neither.
 *
 * `huvela.self.use` is open to a former worker too: their own Documents, payslips, data-subject
 * requests and the exit questionnaire are read under it (ADR 0081). A pre-hire gets neither: hiring
 * participation is opened under the hiring area's own code. `huvela.team.use` is a worker's only.
 */
export const SHARED_CAPABILITIES: Readonly<Record<string, SharedCapability>> = Object.freeze({
  'huvela.self.use': Object.freeze({ self: 'write', manager: 'none', stages: Object.freeze(['worker', 'former'] as const) }),
  'huvela.team.use': Object.freeze({ self: 'read', manager: 'read', stages: DEFAULT_STAGES }),
});

/** What a capability is of no use without: the capability that reads what it changes, the Data Classes it opens. */
export interface CapabilityNeeds {
  readonly read?: string;
  readonly dataClasses?: readonly DataClass[];
}

/** One registration, as the boot test reads it. */
export interface CapabilityRegistration extends CapabilityRules {
  readonly code: string;
  readonly owner: string;
  /** The Actor Stages the code is open in, in a fixed order; always with `worker`. */
  readonly stages: readonly ActorStage[];
  /** What the code is of no use without, when its owner said. */
  readonly needs?: CapabilityNeeds;
  /** The reach sources the code travels through, sorted, when its owner named them; none: `people.person` only. */
  readonly travelsVia?: readonly string[];
}

/** The source of the people area's own reach rows (a Person, and each of their relationships). */
export const PEOPLE_REACH_VIA = 'people.person';

/** The sources a code travels through when its owner names none: the people area's, as before A2. */
export const DEFAULT_TRAVELS_VIA: readonly string[] = Object.freeze([PEOPLE_REACH_VIA]);

/** A reach source code: `<module folder>.<snake_case>`. */
export const REACH_VIA = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.[a-z][a-z0-9_]*$/;

const sameNeeds = (a: CapabilityNeeds | undefined, b: CapabilityNeeds | undefined) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The sources a registration names, sorted and once each, or none; throws on an empty list or a malformed code. */
function travelsViaOf(code: string, travelsVia: readonly string[] | undefined): readonly string[] | undefined {
  if (travelsVia === undefined) return undefined;
  const list = [...new Set(travelsVia)].sort();
  if (list.length === 0) throw new TypeError(`Capability ${code}: travelsVia names at least one reach source`);
  const malformed = list.find(item => !REACH_VIA.test(item));
  if (malformed !== undefined) throw new TypeError(`Capability ${code}: a reach source is named <module folder>.<snake_case>, not "${malformed}"`);
  return Object.freeze(list);
}

/** The released classes in a canonical form (sorted, without empty lists), or none; throws on a class the kernel does not let an area release. */
function releaseOf(code: string, rules: { self: DerivedReach; manager: DerivedReach; release?: ReleasedClasses }): ReleasedClasses | undefined {
  if (!rules.release) return undefined;
  const out: { self?: ReleasedClasses['self']; manager?: ReleasedClasses['manager'] } = {};
  for (const side of ['self', 'manager'] as const) {
    const classes = [...new Set(rules.release[side] ?? [])].sort();
    if (classes.length === 0) continue;
    const refused = classes.find(item => !(RELEASABLE_CLASSES as readonly string[]).includes(item));
    if (refused) throw new TypeError(`Capability ${code}: ${refused} cannot be released on a derived rule (only ${RELEASABLE_CLASSES.join(', ')})`);
    if (rules[side] === 'none') throw new TypeError(`Capability ${code}: a class is released on the ${side} rule, which does not reach it`);
    out[side] = Object.freeze(classes);
  }
  return out.self || out.manager ? Object.freeze(out) : undefined;
}

const registered = new Map<string, CapabilityRegistration>();
const OWNER = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/**
 * Says how far the self rule and the reporting-line rule reach for a capability the `owner` module
 * owns: `none`, `read` or `write` (a write about oneself, or about one's reports), and the Actor
 * Stages it is open in (default `worker` only; a list always includes `worker`). `release` names
 * the classes of `RELEASABLE_CLASSES` (`performance`, `development`) the capability lets through on
 * each derived rule beyond its fixed classes (ADR 0174); `talent` never. `travelsVia` names the
 * reach sources the code travels through (default `people.person` only). Registering the same rules
 * again from the same owner is harmless. Returns the unregistration, for tests.
 */
export function registerCapability(
  code: string,
  rules: {
    owner: string;
    self: DerivedReach;
    manager: DerivedReach;
    release?: ReleasedClasses;
    stages?: readonly ActorStage[];
    needs?: CapabilityNeeds;
    travelsVia?: readonly string[];
  },
): () => void {
  const { owner } = rules;
  const stages = stageList(code, rules.stages);
  const needs = rules.needs ? Object.freeze({ ...rules.needs }) : undefined;
  const travelsVia = travelsViaOf(code, rules.travelsVia);
  if (!OWNER.test(owner)) throw new TypeError(`Capability ${code}: the owner is the registering module's folder, not "${owner}"`);
  if (Object.hasOwn(SHARED_CAPABILITIES, code) && owner !== SHARED_CAPABILITY_OWNER) {
    throw new TypeError(`${code} belongs to ${SHARED_CAPABILITY_OWNER}: ${owner} registers its derived rules under a capability code of its own`);
  }
  if ((GRANT_ONLY_CAPABILITIES as readonly string[]).includes(code) && (rules.self !== 'none' || rules.manager !== 'none')) {
    throw new TypeError(`${code} works only through a Grant naming it: no derived rule may reach it`);
  }
  const release = releaseOf(code, rules);
  const existing = registered.get(code);
  if (existing && existing.owner !== owner) {
    throw new TypeError(`Capability ${code} is owned by ${existing.owner}: ${owner} may not register it`);
  }
  if (existing && (existing.self !== rules.self || existing.manager !== rules.manager || JSON.stringify(existing.release ?? null) !== JSON.stringify(release ?? null))) {
    throw new TypeError(`Capability ${code} is already registered with other derived rules`);
  }
  if (existing && existing.stages.join() !== stages.join()) {
    throw new TypeError(`Capability ${code} is already registered with other stages`);
  }
  if (existing && !sameNeeds(existing.needs, needs)) {
    throw new TypeError(`Capability ${code} is already registered with other needs`);
  }
  if (existing && (existing.travelsVia ?? DEFAULT_TRAVELS_VIA).join() !== (travelsVia ?? DEFAULT_TRAVELS_VIA).join()) {
    throw new TypeError(`Capability ${code} is already registered with other reach sources`);
  }
  if (existing) return () => {};
  const frozen: CapabilityRegistration = Object.freeze({
    code,
    owner,
    self: rules.self,
    manager: rules.manager,
    ...(release ? { release } : {}),
    stages,
    ...(needs ? { needs } : {}),
    ...(travelsVia ? { travelsVia } : {}),
  });
  registered.set(code, frozen);
  return () => {
    if (registered.get(code) === frozen) registered.delete(code);
  };
}

/** Registers the shared capabilities; called by the module's own registration at boot. */
export function registerSharedCapabilities(): void {
  for (const [code, rules] of Object.entries(SHARED_CAPABILITIES)) registerCapability(code, { owner: SHARED_CAPABILITY_OWNER, ...rules });
}

/** The derived rules of a capability. */
export function capabilityRules(code: string): CapabilityRules {
  return registered.get(code) ?? DEFAULT_CAPABILITY_RULES;
}

/** The module that registered a capability, or null when none did. */
export function capabilityOwner(code: string): string | null {
  return registered.get(code)?.owner ?? null;
}

/** The Actor Stages a capability is open in: `worker` only unless its owner registered more. */
export function capabilityStages(code: string): readonly ActorStage[] {
  return registered.get(code)?.stages ?? DEFAULT_STAGES;
}

/** The reach sources a capability travels through: `people.person` only unless its owner named others. */
export function capabilityTravelsVia(code: string): readonly string[] {
  return registered.get(code)?.travelsVia ?? DEFAULT_TRAVELS_VIA;
}

/** The registered capabilities open in a stage beyond `worker`, for the viewer's own summary. */
export function capabilitiesOpenIn(stage: ActorStage): readonly string[] {
  return [...registered.values()].filter(item => item.stages.includes(stage)).map(item => item.code).sort();
}

/** Every registration, by code, for the boot test and diagnostics. */
export function capabilityRegistrations(): readonly CapabilityRegistration[] {
  return [...registered.values()].sort((a, b) => a.code.localeCompare(b.code));
}
