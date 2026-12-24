/**
 * Reading an Audience definition from input (ADR 0140): the closed criteria of the people port, the
 * forbidden list, and the limits. Everything a caller sends goes through `parseAudienceDefinition`,
 * which names every refused path.
 *
 * Forbidden, with no override: anything of the `protected`, `health_*`, `compensation`,
 * `disciplinary` or `performance` classes, age, sex, nationality, union or representative facts,
 * custom fields. The predicate vocabulary already offers none of them; a criterion that asks for one
 * is refused as forbidden (rule `forbidden_criterion`) rather than as unknown, so the author learns
 * that no setting will allow it.
 */
import { z } from 'zod';
import { HuvelaError } from '../errors';
import { Id } from '../ids';
import { RELATIONSHIP_PREDICATE_KINDS, type RelationshipPredicate, relationshipPredicateSchema } from '../people-port';
import { type AudienceDefinition, type AudienceGroup, addressesAnyone } from './domain/definition';

/** At most this many groups, of inclusion and of exclusion each. */
export const MAX_GROUPS = 20;
/** At most this many criteria in one group. */
export const MAX_CRITERIA = 12;
/** At most this many listed Persons, and as many excluded. */
export const MAX_PERSONS = 1000;

/**
 * Criteria asked for by name that an Audience never takes. A kind outside the
 * closed vocabulary that is not here is refused as unknown.
 */
export const FORBIDDEN_CRITERIA = [
  'sex', 'gender', 'sexual_orientation', 'age', 'birth_date', 'date_of_birth', 'nationality', 'citizenship', 'race', 'ethnicity', 'religion',
  'disability', 'health', 'pregnancy', 'marital_status', 'union', 'union_member', 'union_membership', 'representative', 'pay', 'salary',
  'compensation', 'performance', 'rating', 'disciplinary', 'protected', 'custom_field',
] as const;

const FORBIDDEN_PREFIXES = ['health_', 'custom_field', 'protected_', 'union_'];

/** What a caller may pass for a definition: every part optional. */
export interface AudienceDefinitionInput {
  readonly groups?: readonly AudienceGroup[];
  readonly persons?: readonly Id[];
  readonly exclusions?: { readonly groups?: readonly AudienceGroup[]; readonly persons?: readonly Id[] };
}

const groups = z.array(z.array(z.unknown()).max(MAX_CRITERIA)).max(MAX_GROUPS);
const persons = z.array(Id.schema).max(MAX_PERSONS);
const shape = z.object({
  groups: groups.optional(),
  persons: persons.optional(),
  exclusions: z.object({ groups: groups.optional(), persons: persons.optional() }).strict().optional(),
}).strict();

interface Issue {
  readonly path: readonly string[];
  readonly code: string;
  readonly message: string;
}

const isForbidden = (kind: string): boolean =>
  (FORBIDDEN_CRITERIA as readonly string[]).includes(kind) || FORBIDDEN_PREFIXES.some(prefix => kind.startsWith(prefix));

function refusal(code: 'invalid_input' | 'domain_rule_violated', rule: string, issues: readonly Issue[]): HuvelaError {
  return new HuvelaError(code, {
    i18nKey: `huvela.audience.errors.${rule}`,
    message: `audience: ${rule}`,
    details: { rule, issues },
  });
}

/** One group's criteria, or the issues that refuse them, each path under `at`. */
function readGroup(criteria: readonly unknown[], at: readonly string[], issues: Issue[]): AudienceGroup {
  const read: RelationshipPredicate[] = [];
  criteria.forEach((criterion, index) => {
    const path = [...at, String(index)];
    const kind = typeof criterion === 'object' && criterion !== null ? (criterion as { kind?: unknown }).kind : undefined;
    if (typeof kind === 'string' && isForbidden(kind)) {
      issues.push({ path, code: 'forbidden_criterion', message: 'huvela.audience.errors.forbidden_criterion' });
      return;
    }
    if (typeof kind !== 'string' || !(RELATIONSHIP_PREDICATE_KINDS as readonly string[]).includes(kind)) {
      issues.push({ path, code: 'unknown_criterion', message: 'huvela.audience.errors.unknown_criterion' });
      return;
    }
    const parsed = relationshipPredicateSchema.safeParse(criterion);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) issues.push({ path: [...path, ...issue.path.map(String)], code: 'invalid_criterion', message: issue.message });
      return;
    }
    read.push(parsed.data as RelationshipPredicate);
  });
  return read;
}

/**
 * A definition from input or from code, checked: the closed criteria, the forbidden list (refused
 * with `domain_rule_violated`, rule `forbidden_criterion`, and the path of every such criterion),
 * the limits, and that it addresses someone (a group or a listed Person; rule `empty_audience`).
 * Every other refusal is `invalid_input` naming its paths.
 */
export function parseAudienceDefinition(value: unknown): AudienceDefinition {
  const parsed = shape.safeParse(value ?? {});
  if (!parsed.success) {
    throw refusal('invalid_input', 'invalid_definition', parsed.error.issues.map(issue => ({ path: issue.path.map(String), code: issue.code, message: issue.message })));
  }
  const issues: Issue[] = [];
  const included = (parsed.data.groups ?? []).map((criteria, index) => readGroup(criteria, ['groups', String(index)], issues));
  const excluded = (parsed.data.exclusions?.groups ?? []).map((criteria, index) => readGroup(criteria, ['exclusions', 'groups', String(index)], issues));
  const forbidden = issues.filter(issue => issue.code === 'forbidden_criterion');
  if (forbidden.length > 0) throw refusal('domain_rule_violated', 'forbidden_criterion', forbidden);
  if (issues.length > 0) throw refusal('invalid_input', issues.some(issue => issue.code === 'unknown_criterion') ? 'unknown_criterion' : 'invalid_criterion', issues);
  const definition: AudienceDefinition = {
    groups: included,
    persons: parsed.data.persons ?? [],
    exclusions: { groups: excluded, persons: parsed.data.exclusions?.persons ?? [] },
  };
  if (!addressesAnyone(definition)) throw refusal('invalid_input', 'empty_audience', [{ path: ['groups'], code: 'empty_audience', message: 'huvela.audience.errors.empty_audience' }]);
  return definition;
}
