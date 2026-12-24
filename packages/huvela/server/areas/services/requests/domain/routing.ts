/**
 * Routing a Service Request to a Desk, as pure functions.
 *
 * A Desk Service has ordered routing rules `{ when: { legalEntityId?, establishmentId?, country? },
 * desk }` and a default Desk. A request is routed over the Employment Relationship the requester
 * chose at submission: the first rule whose every condition holds names the Desk, else the default
 * Desk does. A condition on the Establishment does not hold when the relationship's Establishment is
 * not known on the day. Grants decide who reads the request inside the Desk; they never decide the
 * route, and nothing widens the route when nobody is covered.
 *
 * `routingTargets` lists, at configuration time, which Legal Entities each rule (and the default
 * Desk) receives requests from, so a module can ask whether that Desk has an agent covering them:
 * each Establishment of the Organization, and each Legal Entity with its Establishment unknown, is
 * routed once, and a rule earlier in the list takes what it matches before a later one sees it.
 */

/** A country is its ISO 3166-1 alpha-2 code, as a Legal Entity stores it. */
const COUNTRY = /^[A-Z]{2}$/;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DESK_KEY = /^[a-z][a-z0-9_]{0,39}$/;

/** The most rules one Desk Service may have. */
export const MAX_ROUTING_RULES = 50;

export interface RoutingCondition {
  readonly legalEntityId?: string;
  readonly establishmentId?: string;
  readonly country?: string;
}

/** A rule as a module stores it: the conditions and the Desk it names. */
export interface RoutingRule<D extends string = string> {
  readonly when: RoutingCondition;
  readonly desk: D;
}

/** The facts of the relationship a request is routed over. */
export interface RoutingFacts {
  readonly legalEntityId: string;
  readonly country: string;
  /** `null` when the relationship's Establishment is not known on the day. */
  readonly establishmentId: string | null;
}

export type RoutingProblem = { readonly rule: string; readonly field: readonly (string | number)[]; readonly params?: Readonly<Record<string, string | number>> };

/** Whether every condition of a rule holds for the facts. */
export function matches(when: RoutingCondition, facts: RoutingFacts): boolean {
  if (when.legalEntityId !== undefined && when.legalEntityId !== facts.legalEntityId) return false;
  if (when.country !== undefined && when.country !== facts.country) return false;
  if (when.establishmentId !== undefined && when.establishmentId !== facts.establishmentId) return false;
  return true;
}

/** The Desk a request goes to: the first rule that holds (its position, from 0), else the default Desk (`rule: null`). */
export function routeOf<D extends string>(rules: readonly RoutingRule<D>[], defaultDesk: D, facts: RoutingFacts): { readonly desk: D; readonly rule: number | null } {
  const index = rules.findIndex(rule => matches(rule.when, facts));
  const found = index >= 0 ? rules[index] : undefined;
  return found ? { desk: found.desk, rule: index } : { desk: defaultDesk, rule: null };
}

/**
 * The rules as typed, cleaned (conditions trimmed, duplicates of the same conditions refused), with
 * each Desk named by its key, or the first problem found. A rule needs at least one condition: the
 * default Desk is the rule without one.
 */
export function checkRoutingRules(input: unknown): RoutingRule[] | RoutingProblem {
  if (!Array.isArray(input)) return { rule: 'routing_rules', field: ['rules'] };
  if (input.length > MAX_ROUTING_RULES) return { rule: 'too_many', field: ['rules'], params: { max: MAX_ROUTING_RULES } };
  const out: RoutingRule[] = [];
  const seen = new Set<string>();
  for (const [index, raw] of input.entries()) {
    if (!raw || typeof raw !== 'object') return { rule: 'routing_rules', field: ['rules', index] };
    const item = raw as { when?: unknown; desk?: unknown };
    if (typeof item.desk !== 'string' || !DESK_KEY.test(item.desk)) return { rule: 'desk_key', field: ['rules', index, 'desk'] };
    const when = (item.when && typeof item.when === 'object' ? item.when : {}) as Record<string, unknown>;
    const condition: { legalEntityId?: string; establishmentId?: string; country?: string } = {};
    for (const [key, value] of Object.entries(when)) {
      if (value === undefined || value === null || value === '') continue;
      if (key === 'legalEntityId' || key === 'establishmentId') {
        if (typeof value !== 'string' || !ID.test(value)) return { rule: 'routing_condition', field: ['rules', index, 'when', key] };
        condition[key] = value;
      }
      else if (key === 'country') {
        const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
        if (!COUNTRY.test(code)) return { rule: 'routing_country', field: ['rules', index, 'when', 'country'] };
        condition.country = code;
      }
      else return { rule: 'routing_condition', field: ['rules', index, 'when', key] };
    }
    if (Object.keys(condition).length === 0) return { rule: 'routing_condition_required', field: ['rules', index, 'when'] };
    const signature = `${condition.legalEntityId ?? ''}|${condition.establishmentId ?? ''}|${condition.country ?? ''}`;
    if (seen.has(signature)) return { rule: 'routing_rule_repeated', field: ['rules', index] };
    seen.add(signature);
    out.push({ when: condition, desk: item.desk });
  }
  return out;
}

export const isRoutingProblem = (value: RoutingRule[] | RoutingProblem): value is RoutingProblem => !Array.isArray(value);

/** A Legal Entity and its Establishments, as `routingTargets` reads the Organization. */
export interface RoutingPlace {
  readonly legalEntityId: string;
  readonly country: string;
  readonly establishmentIds: readonly string[];
}

/** That a rule (or the default Desk, `rule: null`) receives the requests of some people of a Legal Entity. */
export interface RoutingTarget<D extends string = string> {
  readonly rule: number | null;
  readonly desk: D;
  readonly legalEntityId: string;
}

/**
 * Every (rule, Desk, Legal Entity) that receives requests, in rule order then Legal Entity order,
 * each once. A rule that nothing reaches (an earlier rule takes all it would match, or its
 * Establishment is not of its Legal Entity) receives nothing and is absent.
 */
export function routingTargets<D extends string>(rules: readonly RoutingRule<D>[], defaultDesk: D, places: readonly RoutingPlace[]): RoutingTarget<D>[] {
  const found = new Map<string, RoutingTarget<D> & { order: number }>();
  for (const [order, place] of places.entries()) {
    const cells: (string | null)[] = [...place.establishmentIds, null];
    for (const establishmentId of cells) {
      const route = routeOf(rules, defaultDesk, { legalEntityId: place.legalEntityId, country: place.country, establishmentId });
      const key = `${route.rule ?? 'default'}|${place.legalEntityId}`;
      if (!found.has(key)) found.set(key, { rule: route.rule, desk: route.desk, legalEntityId: place.legalEntityId, order });
    }
  }
  return [...found.values()]
    .sort((a, b) => (a.rule ?? MAX_ROUTING_RULES) - (b.rule ?? MAX_ROUTING_RULES) || a.order - b.order)
    .map(item => ({ rule: item.rule, desk: item.desk, legalEntityId: item.legalEntityId }));
}
