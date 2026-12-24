import { describe, expect, it } from 'vitest';
import { Id } from '../../ids';
import { Instant } from '../../time';
import type { DataClass } from '../index';
import {
  type CandidateRequest, type CandidateRule, type GrantFacts, BREAK_GLASS_EXCLUDED, DEFAULT_CAPABILITY_RULES, NO_SELF_READ_CLASSES, ROW_RULES, aboutActor, breakGlassExcludes, candidateRules,
  chooseRule, decideWrite, grantInForce, rowAllowedBy,
} from './rules';

const NOW = Instant.parse('2026-11-14T12:00:00.000Z');
const id = (n: number) => Id.parse(`00000000-0000-7000-8000-${String(n).padStart(12, '0')}`);

function grant(n: number, overrides: Partial<GrantFacts> = {}): GrantFacts {
  return {
    id: id(n),
    kind: 'standard',
    capabilities: ['huvela.people.view'],
    dataClasses: ['directory', 'employment'],
    legalEntityIds: null,
    unitIds: null,
    startsAt: Instant.parse('2026-01-01T00:00:00.000Z'),
    endsAt: null,
    endedAt: null,
    ...overrides,
  };
}

function request(overrides: Partial<CandidateRequest> = {}): CandidateRequest {
  return {
    capability: 'huvela.people.view',
    action: 'read',
    purpose: 'read',
    selfOnly: false,
    can: () => true,
    rules: DEFAULT_CAPABILITY_RULES,
    linked: false,
    hasRelationships: false,
    grants: [],
    now: NOW,
    ...overrides,
  };
}

const keys = (rules: readonly CandidateRule[]) => rules.map(rule => rule.key);
const field = (name: string, ...classes: DataClass[]) => ({ name, classes });

describe('Grants in force', () => {
  it('an ended or not-yet-valid Grant gives nothing', () => {
    expect(grantInForce(grant(1), NOW)).toBe(true);
    expect(grantInForce(grant(1, { startsAt: Instant.parse('2026-11-15T00:00:00.000Z') }), NOW)).toBe(false);
    expect(grantInForce(grant(1, { endsAt: NOW }), NOW)).toBe(false);
    expect(grantInForce(grant(1, { endedAt: Instant.parse('2026-11-14T11:59:59.000Z') }), NOW)).toBe(false);
    const rules = candidateRules(request({ grants: [grant(1, { endedAt: NOW }), grant(2, { startsAt: Instant.parse('2027-01-01T00:00:00.000Z') })] }));
    expect(rules).toEqual([]);
  });

  it('a Grant applies only to a capability its profile names', () => {
    expect(keys(candidateRules(request({ grants: [grant(1, { capabilities: ['huvela.org.view'] })] })))).toEqual([]);
    expect(keys(candidateRules(request({ grants: [grant(1)] })))).toEqual([`grant:${id(1)}`]);
  });

  it('nothing applies without the Host Permission', () => {
    expect(candidateRules(request({ can: () => false, linked: true, hasRelationships: true, grants: [grant(1)] }))).toEqual([]);
  });

  it('a sensitive class needs its own Permission besides the Grant', () => {
    const payroll = grant(1, { dataClasses: ['directory', 'compensation', 'protected'] });
    const without = candidateRules(request({ can: code => code === 'huvela.people.view', grants: [payroll] }));
    expect(without[0]!.classes).toEqual(['directory']);
    const reading = candidateRules(request({ can: code => code !== 'huvela.protected.read', grants: [payroll] }));
    expect(reading[0]!.classes).toEqual(['directory', 'compensation']);
    const writing = candidateRules(request({ action: 'write', can: code => code !== 'huvela.protected.manage', grants: [payroll] }));
    expect(writing[0]!.classes).toEqual(['directory', 'compensation']);
  });
});

describe('the self rule', () => {
  it('reads the self classes of a linked Person, own clinical health included, never whistleblowing identity', () => {
    const [self] = candidateRules(request({ linked: true }));
    expect(self).toMatchObject({ key: 'self', allowedBy: { rule: 'access.self' } });
    expect(self!.classes).toEqual(expect.arrayContaining(['directory', 'employment', 'personal_identity', 'compensation', 'payroll_financial', 'protected', 'health_clinical']));
    expect(self!.classes).not.toContain('whistleblowing_identity');
    expect(self!.classes).not.toContain('disciplinary');
  });

  it('own clinical health needs its class Permission, as every sensitive class does', () => {
    const [self] = candidateRules(request({ linked: true, can: code => code !== 'huvela.health_clinical.read' }));
    expect(self!.classes).not.toContain('health_clinical');
  });

  it('writes only where the area registered the capability for self writes', () => {
    expect(keys(candidateRules(request({ action: 'write', linked: true })))).toEqual([]);
    expect(keys(candidateRules(request({ action: 'write', linked: true, rules: { self: 'write', manager: 'none' } })))).toEqual(['self']);
  });

  it('an unlinked user has no self rule', () => {
    expect(keys(candidateRules(request()))).toEqual([]);
  });

  it('a self-only record has the self rule and nothing else', () => {
    const rules = candidateRules(request({ selfOnly: true, linked: true, hasRelationships: true, grants: [grant(1, { dataClasses: ['protected'] })] }));
    expect(keys(rules)).toEqual(['self']);
    expect(candidateRules(request({ selfOnly: true, grants: [grant(1)] }))).toEqual([]);
  });

  it('a self-only record carries protected without its class Permission, for reading and writing', () => {
    const can = (code: string) => !code.startsWith('huvela.protected.');
    const [read] = candidateRules(request({ selfOnly: true, linked: true, can }));
    expect(read!.classes).toContain('protected');
    const [write] = candidateRules(request({ action: 'write', selfOnly: true, linked: true, can, rules: { self: 'write', manager: 'none' } }));
    expect(write!.classes).toContain('protected');
    expect(decideWrite({ covering: [write!], classes: ['protected'], aboutSelf: true })).toEqual({ allowedBy: { rule: 'access.self' } });
  });

  it('only on a self-only record, and only protected: the other sensitive classes still need their Permission', () => {
    const can = (code: string) => code === 'huvela.people.view';
    const [self] = candidateRules(request({ linked: true, can }));
    expect(self!.classes).not.toContain('protected');
    const [selfOnly] = candidateRules(request({ selfOnly: true, linked: true, can }));
    expect(selfOnly!.classes).toContain('protected');
    for (const sensitive of ['compensation', 'payroll_financial', 'health_occupational', 'payroll_restricted'] as const) {
      expect(selfOnly!.classes).not.toContain(sensitive);
    }
  });

  it('a Grant on a self-only record still opens nothing, protected included', () => {
    const rules = candidateRules(request({ selfOnly: true, can: () => true, grants: [grant(1, { dataClasses: ['protected'] })] }));
    expect(rules).toEqual([]);
  });

  it('releases benefit classes only to their self-only capability, never a Grant or an ordinary read', () => {
    for (const [capability, dataClass] of [['huvela.benefit_choices.elect', 'compensation'], ['huvela.benefits.self', 'payroll_financial']] as const) {
      const can = (code: string) => code === capability;
      const base = request({ capability, linked: true, can, grants: [grant(1, { capabilities: [capability], dataClasses: [dataClass] })] });
      expect(candidateRules({ ...base, selfOnly: true })[0]!.classes).toContain(dataClass);
      expect(candidateRules(base).every(rule => !rule.classes.includes(dataClass))).toBe(true);
      expect(candidateRules({ ...base, selfOnly: true, linked: false })).toEqual([]);
    }
  });
});

describe('the reporting-line rule', () => {
  it('gives a manager directory, employment and time, never pay, protected or clinical', () => {
    const [manager] = candidateRules(request({ hasRelationships: true }));
    expect(manager).toMatchObject({ key: 'manager', allowedBy: { rule: 'access.reporting_line' } });
    expect([...manager!.classes].sort()).toEqual(['directory', 'employment', 'time']);
  });

  it('does not reach capabilities that need a Grant naming them', () => {
    const merge = request({ capability: 'huvela.people.merge', linked: true, hasRelationships: true });
    expect(candidateRules(merge)).toEqual([]);
    expect(keys(candidateRules({ ...merge, grants: [grant(1, { capabilities: ['huvela.people.merge'] })] }))).toEqual([`grant:${id(1)}`]);
  });

  it('an export is covered by Grants only', () => {
    expect(keys(candidateRules(request({ purpose: 'export', linked: true, hasRelationships: true, grants: [grant(1)] })))).toEqual([`grant:${id(1)}`]);
  });
});

describe('Designated Reviewer Grants (A5)', () => {
  const policy = id(90);
  const reviewer = (overrides: Partial<GrantFacts> = {}) => grant(1, {
    dataClasses: ['directory', 'health_clinical'],
    constraints: { maxDuration: { months: 12 }, excludeOwnLine: true, requiresAcceptance: { policy } },
    ...overrides,
  });

  it('gives nothing before its Acceptance', () => {
    expect(candidateRules(request({ grants: [reviewer()] }))).toEqual([]);
    expect(keys(candidateRules(request({ grants: [reviewer()], acceptedGrantIds: [id(1)] })))).toEqual([`grant:${id(1)}`]);
  });

  it('its population leaves out the holder\'s own line; an ordinary Grant\'s does not', () => {
    const [rule] = candidateRules(request({ grants: [reviewer()], acceptedGrantIds: [id(1)] }));
    expect(rule!.population).toEqual({ kind: 'grant', legalEntityIds: null, unitIds: null, excludeOwnLine: true });
    expect(rule!.classes).toContain('health_clinical');
    const [plain] = candidateRules(request({ grants: [grant(2)] }));
    expect(plain!.population).toMatchObject({ excludeOwnLine: false });
  });

  it('gives nothing after its end', () => {
    const ended = reviewer({ endsAt: NOW });
    expect(candidateRules(request({ grants: [ended], acceptedGrantIds: [id(1)] }))).toEqual([]);
  });
});

describe('break-glass', () => {
  it('never reaches clinical health or whistleblowing identity', () => {
    const glass = grant(1, { kind: 'break_glass', dataClasses: ['directory', 'health_occupational', 'health_clinical', 'whistleblowing_identity'] });
    expect(candidateRules(request({ grants: [glass] }))[0]!.classes).toEqual(['directory', 'health_occupational']);
  });
});

describe('the rule a row is read under', () => {
  const directoryOnly = candidateRules(request({ grants: [grant(1, { dataClasses: ['directory'] })] }))[0]!;
  const payOnly = candidateRules(request({ grants: [grant(2, { dataClasses: ['compensation'] })] }))[0]!;
  const fields = [field('id'), field('name', 'directory'), field('salary', 'compensation')];

  it('two Grants that only together would cover a request do not: the row keeps what one of them gives', () => {
    const decision = chooseRule([directoryOnly, payOnly], fields)!;
    expect(decision.rule.key).toBe(directoryOnly.key);
    expect(decision.kept).toEqual(['id', 'name']);
    expect(decision.hidden).toEqual(['salary']);
  });

  it('a field of two classes needs one rule with both', () => {
    const both = candidateRules(request({ grants: [grant(3, { dataClasses: ['directory', 'compensation'] })] }))[0]!;
    const mixed = [field('id'), field('note', 'directory', 'compensation')];
    expect(chooseRule([directoryOnly, payOnly], mixed)!.kept).toEqual(['id']);
    expect(chooseRule([directoryOnly, both], mixed)!.kept).toEqual(['id', 'note']);
  });

  it('no covering rule, no decision', () => {
    expect(chooseRule([], fields)).toBeNull();
  });
});

describe('writes', () => {
  const hr = candidateRules(request({ action: 'write', grants: [grant(1, { dataClasses: ['directory', 'employment'] })] }))[0]!;
  const self = candidateRules(request({ action: 'write', linked: true, rules: { self: 'write', manager: 'none' } }))[0]!;

  it('need one rule with every class touched', () => {
    expect(decideWrite({ covering: [hr], classes: ['employment'], aboutSelf: false })).toEqual({ allowedBy: { grantId: id(1) } });
    expect(decideWrite({ covering: [hr], classes: ['employment', 'compensation'], aboutSelf: false })).toEqual({ refused: 'classes_not_covered' });
    expect(decideWrite({ covering: [], classes: ['employment'], aboutSelf: false })).toEqual({ refused: 'outside_population' });
  });

  it('a Grant that covers the actor\'s own relationship does not authorise a write about the actor; neither does break-glass', () => {
    expect(decideWrite({ covering: [hr], classes: ['employment'], aboutSelf: true })).toEqual({ refused: 'no_self_write' });
    const glass = candidateRules(request({ action: 'write', grants: [grant(2, { kind: 'break_glass' })] }))[0]!;
    expect(decideWrite({ covering: [glass], classes: ['directory'], aboutSelf: true })).toEqual({ refused: 'no_self_write' });
    expect(decideWrite({ covering: [hr, self], classes: ['employment'], aboutSelf: true })).toEqual({ allowedBy: { rule: 'access.self' } });
  });
});

describe('the Data Classes of the later areas', () => {
  const SESSION_17: readonly DataClass[] = [
    'payroll_restricted', 'compensation_planning', 'candidate_pay', 'talent', 'development', 'internal_content', 'intranet_activity',
  ];

  it('the self rule reaches only payroll_restricted of them, and the reporting line none', () => {
    const [self, manager] = candidateRules(request({ linked: true, hasRelationships: true }));
    expect(SESSION_17.filter(item => self!.classes.includes(item))).toEqual(['payroll_restricted']);
    expect(SESSION_17.filter(item => manager!.classes.includes(item))).toEqual([]);
  });

  it('own restricted payroll lines need the class Permission, as every sensitive class does', () => {
    const [self] = candidateRules(request({ linked: true, can: code => code !== 'huvela.payroll_restricted.read' }));
    expect(self!.classes).not.toContain('payroll_restricted');
  });

  it('no derived rule reaches compensation planning, whatever the capability registers', () => {
    const rules = candidateRules(request({ linked: true, hasRelationships: true, rules: { self: 'write', manager: 'write' } }));
    for (const rule of rules) expect(rule.classes, rule.key).not.toContain('compensation_planning');
  });

  it('the class codes of planning and talent need a Grant naming them', () => {
    for (const capability of ['huvela.compensation_planning.read', 'huvela.talent.read', 'huvela.talent.manage']) {
      expect(candidateRules(request({ capability, linked: true, hasRelationships: true })), capability).toEqual([]);
    }
    const planner = grant(1, { capabilities: ['huvela.compensation_planning.read'], dataClasses: ['compensation_planning'] });
    expect(candidateRules(request({ capability: 'huvela.compensation_planning.read', linked: true, grants: [planner] }))[0]!.classes).toEqual(['compensation_planning']);
  });

  it('a Grant carrying payroll_restricted reads a field of it with the read code and writes it only with the manage code', () => {
    const fields = [field('id'), field('court_order', 'payroll_restricted')];
    const payroll = grant(1, { capabilities: ['huvela.people.view'], dataClasses: ['payroll_restricted'] });
    const reading = candidateRules(request({ can: code => code !== 'huvela.payroll_restricted.manage', grants: [payroll] }));
    expect(chooseRule(reading, fields)!.kept).toEqual(['id', 'court_order']);
    const writing = candidateRules(request({ action: 'write', can: code => code !== 'huvela.payroll_restricted.manage', grants: [payroll] }));
    expect(writing[0]!.classes).toEqual([]);
    const other = candidateRules(request({ grants: [grant(2, { dataClasses: ['payroll_financial'] })] }));
    expect(chooseRule(other, fields)!.kept).toEqual(['id']);
  });

  it('talent is written with its manage code', () => {
    const talent = grant(1, { capabilities: ['huvela.people.manage'], dataClasses: ['talent'] });
    const writing = candidateRules(request({ capability: 'huvela.people.manage', action: 'write', can: code => code !== 'huvela.talent.read', grants: [talent] }));
    expect(writing[0]!.classes).toEqual(['talent']);
  });

  it('break-glass never reaches talent', () => {
    const glass = grant(1, { kind: 'break_glass', dataClasses: ['directory', 'talent', 'payroll_restricted'] });
    expect(candidateRules(request({ grants: [glass] }))[0]!.classes).toEqual(['directory', 'payroll_restricted']);
    const standard = grant(2, { dataClasses: ['directory', 'talent'] });
    expect(candidateRules(request({ grants: [standard] }))[0]!.classes).toEqual(['directory', 'talent']);
  });
});

describe('the Involvement Rule, released classes and no self read (ADR 0174)', () => {
  const hiring = { id: 'recruiting.hiring_team', roles: { interviewer: ['directory', 'recruitment'] as DataClass[], recruiter: ['directory', 'recruitment', 'candidate_pay'] as DataClass[] } };

  it('gives one read candidate per role of each rule, for a linked actor, after the derived rules and before Grants', () => {
    const rules = candidateRules(request({ linked: true, involvement: [hiring], grants: [grant(1)] }));
    expect(keys(rules)).toEqual(['self', 'involvement:recruiting.hiring_team:interviewer', 'involvement:recruiting.hiring_team:recruiter', `grant:${id(1)}`]);
    expect(rules[2]).toEqual({
      key: 'involvement:recruiting.hiring_team:recruiter',
      allowedBy: { rule: 'recruiting.hiring_team' },
      population: { kind: 'involvement', rule: 'recruiting.hiring_team', role: 'recruiter' },
      classes: ['directory', 'recruitment', 'candidate_pay'],
    });
  });

  it('narrows a role\'s sensitive classes to their Permissions, and is never a writer, an exporter or a self-only reader', () => {
    const [, recruiter] = candidateRules(request({ linked: true, rules: { self: 'none', manager: 'none' }, involvement: [hiring], can: code => code !== 'huvela.candidate_pay.read' }));
    expect(recruiter!.classes).toEqual(['directory', 'recruitment']);
    expect(candidateRules(request({ involvement: [hiring] }))).toEqual([]);
    expect(candidateRules(request({ linked: true, action: 'write', rules: { self: 'none', manager: 'none' }, involvement: [hiring] }))).toEqual([]);
    expect(candidateRules(request({ linked: true, purpose: 'export', involvement: [hiring] }))).toEqual([]);
    expect(keys(candidateRules(request({ linked: true, selfOnly: true, involvement: [hiring] })))).toEqual(['self']);
  });

  it('adds the released classes to the self and reporting-line rules of that capability only', () => {
    const released = { self: 'read' as const, manager: 'read' as const, release: { self: ['performance' as const], manager: ['development' as const] } };
    const [self, manager] = candidateRules(request({ linked: true, hasRelationships: true, rules: released }));
    expect(self!.classes).toContain('performance');
    expect(self!.classes).not.toContain('development');
    expect(manager!.classes).toEqual(['directory', 'employment', 'time', 'development']);
    const [plain] = candidateRules(request({ linked: true }));
    expect(plain!.classes).not.toContain('performance');
  });

  it('keeps the self rule whole about the actor, and takes the no-self-read classes from every other rule', () => {
    const [self, , holder] = candidateRules(request({
      linked: true,
      rules: { self: 'read', manager: 'none', release: { self: ['performance'] } },
      involvement: [{ id: 'performance.participants', roles: { calibrator: ['directory', 'performance', 'talent'] } }],
      grants: [grant(1, { dataClasses: ['directory', 'performance', 'talent', 'compensation_planning', 'compensation'] })],
    }));
    expect(aboutActor(self!)).toBe(self);
    expect(aboutActor(holder!).classes).toEqual(['directory', 'compensation']);
    expect(NO_SELF_READ_CLASSES).toEqual(['performance', 'talent', 'compensation_planning']);
  });
});

describe('what allowed a row', () => {
  const glassIds = new Set([id(1)]);
  const isGlass = (grantId: Id) => glassIds.has(grantId);

  it('names each rule, with the Involvement Rule\'s or the Grant\'s id', () => {
    const rules = candidateRules(request({
      linked: true,
      hasRelationships: true,
      involvement: [{ id: 'performance.participants', roles: { reviewer: ['directory'] } }],
      grants: [grant(1, { kind: 'break_glass' }), grant(2)],
    }));
    expect(rules.map(rule => rowAllowedBy(rule, isGlass))).toEqual([
      { rule: 'self' },
      { rule: 'reporting_line' },
      { rule: 'involvement', id: 'performance.participants' },
      { rule: 'grant', id: id(2) },
      { rule: 'break_glass', id: id(1) },
    ]);
    expect(ROW_RULES).toEqual(['self', 'reporting_line', 'involvement', 'grant', 'break_glass']);
  });

  it('tries break-glass Grants after every other Grant, so a tie reports the narrowest', () => {
    const glass = grant(1, { kind: 'break_glass' });
    const standard = grant(2);
    expect(keys(candidateRules(request({ grants: [glass, standard] })))).toEqual([`grant:${id(2)}`, `grant:${id(1)}`]);
    const decision = chooseRule(candidateRules(request({ grants: [glass, standard] })), [field('name', 'directory')]);
    expect(rowAllowedBy(decision!.rule, isGlass)).toEqual({ rule: 'grant', id: id(2) });
    const wider = grant(1, { kind: 'break_glass', dataClasses: ['directory', 'compensation'] });
    const widest = chooseRule(candidateRules(request({ grants: [wider, standard] })), [field('name', 'directory'), field('salary', 'compensation')]);
    expect(rowAllowedBy(widest!.rule, isGlass)).toEqual({ rule: 'break_glass', id: id(1) });
  });

  it('a break-glass Grant carries neither talent nor its class codes', () => {
    const glass = grant(1, { kind: 'break_glass', capabilities: ['huvela.talent.read', 'huvela.talent.manage', 'huvela.people.view'], dataClasses: ['directory', 'talent'] });
    expect(candidateRules(request({ capability: 'huvela.talent.read', grants: [glass] }))).toEqual([]);
    expect(candidateRules(request({ capability: 'huvela.talent.manage', action: 'write', grants: [glass] }))).toEqual([]);
    expect(candidateRules(request({ grants: [glass] }))[0]!.classes).toEqual(['directory']);
    expect(BREAK_GLASS_EXCLUDED).toContain('talent');
    expect(breakGlassExcludes('huvela.talent.read')).toBe(true);
    expect(breakGlassExcludes('huvela.talent.manage')).toBe(true);
  });
});
