import { describe, expect, it } from 'vitest';
import { type Id, newId } from '../../ids';
import { Instant } from '../../time';
import { coveringRule, entitlementGrants, populationCovers, rowLevelRules } from './aggregate';
import { type CandidateRule, type GrantFacts, breakGlassExcludes, candidateRules } from './rules';
import { signatureContent } from './signature';

const NOW = Instant.parse('2026-11-14T12:00:00.000Z');
const BEFORE = Instant.parse('2026-01-01T00:00:00.000Z');
const LE_A = newId();
const LE_B = newId();
const UNIT = newId();

const grant = (facts: Partial<GrantFacts> = {}): GrantFacts => ({
  id: newId(),
  kind: 'standard',
  capabilities: ['huvela.insights.view'],
  dataClasses: ['directory'],
  aggregateEntitlements: [],
  legalEntityIds: null,
  unitIds: null,
  startsAt: BEFORE,
  endsAt: null,
  endedAt: null,
  ...facts,
});

const all = () => true;

describe('populationCovers', () => {
  const population = (legalEntityIds: readonly Id[] | null, unitIds: readonly Id[] | null = null, excludeOwnLine = false) => (
    { kind: 'grant' as const, legalEntityIds, unitIds, excludeOwnLine }
  );

  it('holds for a scope inside what the Grant names, and not for a wider one', () => {
    expect(populationCovers(population(null), {})).toBe(true);
    expect(populationCovers(population([LE_A]), { legalEntityIds: [LE_A] })).toBe(true);
    expect(populationCovers(population([LE_A]), { legalEntityIds: [LE_A], unitIds: [UNIT] })).toBe(true);
    expect(populationCovers(population([LE_A]), { legalEntityIds: [LE_A, LE_B] })).toBe(false);
    expect(populationCovers(population([LE_A]), {})).toBe(false);
    expect(populationCovers(population([LE_A]), { legalEntityIds: [] })).toBe(false);
    expect(populationCovers(population(null, [UNIT]), { unitIds: [UNIT] })).toBe(true);
    expect(populationCovers(population(null, [UNIT]), { unitIds: [newId()] })).toBe(false);
    expect(populationCovers(population(null, [UNIT]), {})).toBe(false);
  });

  it('never holds for a derived rule or a Grant leaving its holder\'s line out', () => {
    expect(populationCovers({ kind: 'self' }, {})).toBe(false);
    expect(populationCovers({ kind: 'reporting_line' }, {})).toBe(false);
    expect(populationCovers(population(null, null, true), {})).toBe(false);
  });

  it('never holds for an area Grant over a population kind (A4), whatever Legal Entities it names', () => {
    const area = grant({ legalEntityIds: null, populationKind: { code: 'sample.review_assignment', ref: { reviewId: newId() } }, resource: { kind: 'sample_review', id: newId() } });
    const [rule] = candidateRules({
      capability: 'huvela.insights.view',
      action: 'read',
      purpose: 'read',
      selfOnly: false,
      can: all,
      rules: { self: 'none', manager: 'none' },
      linked: false,
      hasRelationships: false,
      grants: [area],
      now: NOW,
    });
    expect(rule?.population).toMatchObject({ kind: 'grant', populationKind: area.populationKind, resource: area.resource });
    expect(populationCovers(rule!.population, {})).toBe(false);
  });
});

describe('entitlementGrants', () => {
  const request = (grants: readonly GrantFacts[], options: { can?: (code: string) => boolean; accepted?: readonly Id[] } = {}) => entitlementGrants({
    capability: 'huvela.insights.view',
    entitlement: 'huvela.people_cost.view',
    can: options.can ?? all,
    grants,
    acceptedGrantIds: options.accepted ?? [],
    now: NOW,
  });

  it('keeps the Grants carrying the capability and the entitlement together, in force', () => {
    const entitled = grant({ aggregateEntitlements: ['huvela.people_cost.view'] });
    const other = grant({ aggregateEntitlements: ['huvela.performance.aggregate'] });
    const elsewhere = grant({ capabilities: ['huvela.people.view'], aggregateEntitlements: ['huvela.people_cost.view'] });
    const ended = grant({ aggregateEntitlements: ['huvela.people_cost.view'], endedAt: BEFORE });
    expect(request([entitled, other, elsewhere, ended])).toEqual([entitled]);
  });

  it('never keeps break-glass, a Grant waiting for its Acceptance, or one whose codes the session lacks', () => {
    const breakGlass = grant({ kind: 'break_glass', aggregateEntitlements: ['huvela.people_cost.view'] });
    const waiting = grant({ aggregateEntitlements: ['huvela.people_cost.view'], constraints: { requiresAcceptance: { policy: newId() } } });
    expect(request([breakGlass, waiting])).toEqual([]);
    expect(request([waiting], { accepted: [waiting.id] })).toEqual([waiting]);
    const entitled = grant({ aggregateEntitlements: ['huvela.people_cost.view'] });
    expect(request([entitled], { can: code => code !== 'huvela.people_cost.view' })).toEqual([]);
  });
});

describe('coveringRule', () => {
  const rules = (grants: readonly GrantFacts[], can: (code: string) => boolean = all): CandidateRule[] => candidateRules({
    capability: 'huvela.insights.view',
    action: 'read',
    purpose: 'read',
    selfOnly: false,
    can,
    rules: { self: 'none', manager: 'none' },
    linked: false,
    hasRelationships: false,
    grants,
    now: NOW,
  });

  it('prefers a Grant carrying the classes row-level, then one carrying the entitlement, over the whole scope', () => {
    const rowLevel = grant({ dataClasses: ['directory', 'compensation'], legalEntityIds: [LE_B] });
    const entitled = grant({ aggregateEntitlements: ['huvela.people_cost.view'], legalEntityIds: [LE_A] });
    const candidates = rowLevelRules(rules([rowLevel, entitled]), ['compensation']);
    expect(candidates.map(rule => rule.allowedBy)).toEqual([{ grantId: rowLevel.id }]);
    expect(coveringRule({ rowLevel: candidates, entitled: [entitled], scope: { legalEntityIds: [LE_B] } })).toEqual({ basis: 'row_level', allowedBy: { grantId: rowLevel.id } });
    expect(coveringRule({ rowLevel: candidates, entitled: [entitled], scope: { legalEntityIds: [LE_A] } })).toEqual({ basis: 'aggregate', allowedBy: { grantId: entitled.id } });
    expect(coveringRule({ rowLevel: candidates, entitled: [entitled], scope: { legalEntityIds: [LE_A, LE_B] } })).toBeNull();
  });

  it('a row-level class needs its Permission; an entitlement does not', () => {
    const rowLevel = grant({ dataClasses: ['directory', 'compensation'] });
    expect(rowLevelRules(rules([rowLevel], code => code !== 'huvela.compensation.read'), ['compensation'])).toEqual([]);
  });
});

describe('break-glass and the aggregate and diversity codes', () => {
  it('excludes the diversity code and every aggregate code of insights', () => {
    expect(breakGlassExcludes('huvela.insights.diversity_view')).toBe(true);
    expect(breakGlassExcludes('huvela.insights.aggregate_guarded')).toBe(true);
    expect(breakGlassExcludes('huvela.insights.aggregate_absence_health')).toBe(true);
    expect(breakGlassExcludes('huvela.insights.view')).toBe(false);
  });

  it('a break-glass Grant is no candidate rule for them', () => {
    const breakGlass = grant({ kind: 'break_glass', capabilities: ['huvela.insights.diversity_view', 'huvela.insights.view'] });
    const base = { action: 'read' as const, purpose: 'read' as const, selfOnly: false, can: all, rules: { self: 'none' as const, manager: 'none' as const }, linked: false, hasRelationships: false, grants: [breakGlass], now: NOW };
    expect(candidateRules({ ...base, capability: 'huvela.insights.diversity_view' })).toEqual([]);
    expect(candidateRules({ ...base, capability: 'huvela.insights.view' })).toHaveLength(1);
  });
});

describe('signatureContent', () => {
  const input = (grants: readonly GrantFacts[], extra: Partial<Parameters<typeof signatureContent>[0]> = {}) => signatureContent({
    stage: null,
    personId: null,
    relationshipIds: [],
    reportingLine: [],
    permissions: ['huvela.insights.view', 'huvela.people.view'],
    grants,
    acceptedGrantIds: [],
    now: NOW,
    ...extra,
  });

  it('depends on what Grants give, not on their ids, dates or order', () => {
    const one = grant({ legalEntityIds: [LE_A, LE_B], dataClasses: ['directory', 'employment'] });
    const same = grant({ legalEntityIds: [LE_B, LE_A], dataClasses: ['employment', 'directory'], startsAt: Instant.parse('2025-05-05T00:00:00.000Z'), endsAt: Instant.parse('2027-01-01T00:00:00.000Z') });
    const other = grant({ legalEntityIds: [LE_A] });
    expect(input([one, other])).toBe(input([other, same]));
    expect(input([one])).toBe(input([one, same]));
    expect(input([one])).not.toBe(input([other]));
    expect(input([one])).toBe(input([one], { permissions: ['huvela.people.view', 'huvela.insights.view'] }));
    expect(input([one])).not.toBe(input([one], { permissions: ['huvela.people.view'] }));
  });

  it('leaves out a Grant not in force or waiting for its Acceptance, and what break-glass never carries', () => {
    const scheduled = grant({ startsAt: Instant.parse('2027-01-01T00:00:00.000Z') });
    const waiting = grant({ constraints: { requiresAcceptance: { policy: newId() } } });
    expect(input([scheduled, waiting])).toBe(input([]));
    expect(input([waiting], { acceptedGrantIds: [waiting.id] })).not.toBe(input([]));
    const breakGlass = grant({ kind: 'break_glass', capabilities: ['huvela.insights.view'], dataClasses: ['directory'] });
    const wider = grant({
      kind: 'break_glass',
      capabilities: ['huvela.insights.view', 'huvela.insights.diversity_view'],
      dataClasses: ['directory', 'health_clinical'],
      aggregateEntitlements: ['huvela.people_cost.view'],
    });
    expect(input([breakGlass])).toBe(input([wider]));
  });

  it('depends on the derived rules\' results and the actor\'s stage', () => {
    const person = newId();
    expect(input([], { personId: person, stage: 'former' })).not.toBe(input([], { personId: person, stage: 'worker' }));
    expect(input([], { personId: person })).not.toBe(input([]));
    expect(input([], { personId: person, reportingLine: [newId()] })).not.toBe(input([], { personId: person }));
  });
});
