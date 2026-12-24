/**
 * The two registries of the `action-plans` kernel module (ADR 0172), filled from areas' composition
 * files at boot:
 *
 * - `registerOriginKind(kind)`: an area whose findings can have Action Plans (`compensation` for an
 *   equity finding, `climate` for what a survey heard, `insights` for a Metric). It names the Host
 *   Permission that manages its plans, a visibility predicate the kernel evaluates for every row it
 *   reads (in SQL, or one answer for every row), the Data Class of the plans' text, the guard run in
 *   the transaction that activates one, the retention rule and the route of the area's page.
 * - `registerActionSummarySource(source)`: an area that keeps its own action record (`safety`'s
 *   Actions) and lists it in the shared view by summary.
 *
 * Codes are `<module folder>.<snake_case>`. A code registered twice throws at boot. Each call
 * returns its unregistration, for tests.
 */
import type { PermissionCode } from '@imans/app-kit';
import type { SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { type DataClass, isDataClass } from '../../db/schema/columns';
import type { CommandContext, OperationContext } from '../http';
import type { Id } from '../ids';
import type { LocalDate } from '../time';
import type { PlanState, ScopeKind } from './schema';

const CODE = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9_]*$/;
const PERMISSION = /^huvela\.[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;

/** What a plan is about. */
export type PlanScope
  = | { readonly kind: 'organization' }
    | { readonly kind: 'legal_entity'; readonly legalEntityId: Id }
    | { readonly kind: 'unit'; readonly unitId: Id; readonly legalEntityId?: Id | null };

/** The plan's columns a visibility predicate is written over. */
export interface PlanColumns {
  readonly id: AnyPgColumn;
  readonly originRef: AnyPgColumn;
  readonly ownerPersonId: AnyPgColumn;
  readonly scopeKind: AnyPgColumn;
  readonly legalEntityId: AnyPgColumn;
  readonly unitId: AnyPgColumn;
  readonly state: AnyPgColumn;
}

/** A plan as an Origin Kind's guard and route read it. */
export interface PlanFacts {
  readonly id: Id;
  readonly originKind: string;
  readonly originRef: string;
  readonly title: string;
  readonly scope: PlanScope;
  readonly scopeKind: ScopeKind;
  readonly ownerPersonId: Id;
  readonly startsOn: LocalDate | null;
  readonly dueOn: LocalDate | null;
  readonly state: PlanState;
  /** How many actions it has that are not dropped. */
  readonly actions: number;
}

/** Why an Origin Kind's guard refuses to activate a plan: the area's own copy key. */
export interface ActivationRefusal {
  readonly i18nKey: string;
  readonly params?: Readonly<Record<string, string>>;
}

export interface OriginKind {
  /** `<module folder>.<snake_case>`: `climate.round`, `compensation.equity`. */
  readonly code: string;
  /** The copy key of its name, shown in the shared view. */
  readonly labelKey: string;
  /** The Host Permission that manages its plans (`huvela.climate_plans.manage`). */
  readonly managePermission: PermissionCode;
  /**
   * Who sees a plan: a condition over the plan's columns (the viewer's Grant scopes over its Legal
   * Entity and unit, a join to the area's own table by plan id), or one answer for every plan. The
   * plan's owner and, for their own actions, the action owners see it whatever it answers.
   */
  visible(ctx: OperationContext, plan: PlanColumns): SQL | boolean | Promise<SQL | boolean>;
  /** The class of the plans' text; a sensitive one also needs its class Permission to read. */
  readonly dataClass: DataClass;
  /** Run in the activating transaction: `null` lets the plan become active. */
  activationGuard(ctx: CommandContext, plan: PlanFacts): ActivationRefusal | null | Promise<ActivationRefusal | null>;
  /** The retention rule of its plans (a code the privacy module resolves with the pack's minima). */
  readonly retention: string;
  /** The route of the area's page for a plan, under `/huvela/`. */
  href(plan: { readonly id: Id; readonly originRef: string }): string;
  /**
   * Whether completing an action's Task completes the action (default `true`). `false` keeps the
   * action open until someone who manages the plan, or its owner, completes it in the plan.
   */
  readonly taskCompletesAction?: boolean;
}

/** One action of another area's record, as the shared view lists it. */
export interface ActionSummary {
  /** The source's own id of the record. */
  readonly id: string;
  readonly title: string;
  /** The source's own state code, and its copy key. */
  readonly state: string;
  readonly stateLabelKey: string;
  /** Whether it still waits for something to be done. */
  readonly open: boolean;
  readonly ownerPersonId: Id | null;
  readonly dueOn: LocalDate | null;
  readonly overdue: boolean;
  /** The route of the area's page, under `/huvela/`. */
  readonly href: string;
}

/** What the shared view asks a summary source for. */
export interface SummaryFilter {
  readonly status: 'open' | 'closed' | 'all';
  /** Today, for overdue. */
  readonly on: LocalDate;
}

export interface ActionSummarySource {
  /** `<module folder>.<snake_case>`: `safety.actions`. */
  readonly key: string;
  /** The copy key of its name, shown in the shared view. */
  readonly labelKey: string;
  /** The records the viewer may see; none when they may see none. */
  summaries(ctx: OperationContext, filter: SummaryFilter): Promise<readonly ActionSummary[]>;
}

const originKinds = new Map<string, OriginKind>();
const summarySources = new Map<string, ActionSummarySource>();

function checkCode(code: string, what: string): void {
  if (!CODE.test(code)) throw new TypeError(`An ${what} is <module folder>.<snake_case>, not "${code}"`);
}

/** Registers an Origin Kind, from the area's composition file. */
export function registerOriginKind(kind: OriginKind): () => void {
  checkCode(kind.code, 'Origin Kind');
  if (originKinds.has(kind.code)) throw new TypeError(`The Origin Kind ${kind.code} is registered twice`);
  if (!PERMISSION.test(kind.managePermission)) throw new TypeError(`The Origin Kind ${kind.code} names "${kind.managePermission}", not a Permission huvela.<resource>.<action>`);
  if (!isDataClass(kind.dataClass)) throw new TypeError(`The Origin Kind ${kind.code} names an unknown Data Class "${String(kind.dataClass)}"`);
  checkCode(kind.retention, 'Origin Kind retention rule');
  originKinds.set(kind.code, kind);
  return () => {
    if (originKinds.get(kind.code) === kind) originKinds.delete(kind.code);
  };
}

/** Registers a source of action summaries for the shared view, from the area's composition file. */
export function registerActionSummarySource(source: ActionSummarySource): () => void {
  checkCode(source.key, 'action summary source key');
  if (summarySources.has(source.key)) throw new TypeError(`The action summary source ${source.key} is registered twice`);
  summarySources.set(source.key, source);
  return () => {
    if (summarySources.get(source.key) === source) summarySources.delete(source.key);
  };
}

export const originKindOf = (code: string): OriginKind | null => originKinds.get(code) ?? null;

export const registeredOriginKinds = (): readonly OriginKind[] => [...originKinds.values()];

export const registeredSummarySources = (): readonly ActionSummarySource[] => [...summarySources.values()];
