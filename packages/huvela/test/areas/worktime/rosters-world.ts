/**
 * Test arrangements for the `rosters` group of `worktime`: a Brazilian company on a manual clock
 * (Saturday 14 November 2026), its Establishment with a day and a night Shift Template, a rostered
 * schedule and a weekly pattern, a Crew, and real hires through the people area: a manager, two
 * reports in the Crew (one rostered, one on the pattern) and a third member nobody manages. The
 * harness's people port knows each with the same ids and the reporting line.
 */
import type { PermissionCode } from '@imans/app-kit';
import { confirmRelationship, createPerson, draftRelationship } from '../../../server/areas/people';
import { saveCrew, saveSchedule, saveShiftTemplate } from '../../../server/areas/worktime';
import type { ShiftTemplateContent } from '../../../server/areas/worktime';
import { fictionalCpf } from '../../../server/demo/domain/numbers';
import { linkPerson } from '../../../server/kernel/access';
import type { Id } from '../../../server/kernel/ids';
import { Instant, LocalDate, LocalTime, type ManualClock, manualClock } from '../../../server/kernel/time';
import { type TestContext, accessAdministrator, createTestContext, grantFor, seen } from '../../support';
import { placementFacts, testEstablishment } from '../people/placement';
import { brazilianEntity } from './world';

/** Saturday 14 November 2026, noon in São Paulo. */
export const NOW = Instant.parse('2026-11-14T15:00:00Z');
export const day = (text: string) => LocalDate.parse(text);

export interface Member {
  readonly personId: Id;
  readonly relationshipId: Id;
  readonly legalEntityId: Id;
}

export interface RostersWorld {
  readonly t: TestContext;
  readonly clock: ManualClock;
  readonly legalEntityId: Id;
  readonly establishmentId: Id;
  readonly crewId: Id;
  readonly dayTemplate: Id;
  readonly nightTemplate: Id;
  readonly manager: Member;
  /** On the rostered schedule: the published roster is their whole plan. */
  readonly rostered: Member;
  /** On the weekly pattern: a Planned Shift overrides a date. */
  readonly patterned: Member;
  /** In the Crew, managed by nobody the manager reaches. */
  readonly outsider: Member;
  readonly managerSession: TestContext;
  readonly rosteredSession: TestContext;
}

const wall = (time: string, next = false) => ({ day: (next ? 1 : 0) as 0 | 1, time: LocalTime.parse(time) });

function template(from: string, to: string): ShiftTemplateContent {
  const crosses = LocalTime.parse(to) <= LocalTime.parse(from);
  return { segments: [{ kind: 'work', from: wall(from), to: wall(to, crosses) }], attribution: 'start_date', punchWindow: { leadSeconds: 3600, lagSeconds: 3600 }, holidayTreatment: 'off' };
}

let names = 0;
let worlds = 0;

async function hire(t: TestContext, input: { legalEntityId: Id; arrangement: Record<string, unknown>; managerId?: Id; start?: string }): Promise<Member> {
  names += 1;
  const name = `Rita Barros ${names}`;
  const personId = (await createPerson(t.ctx, {
    civilIdentity: { legalName: name, givenNames: 'Rita', familyNames: `Barros ${names}`, birthDate: day('1991-02-03') },
    identifiers: [{ scheme: 'cpf', issuingCountry: 'BR', value: fictionalCpf(`rosters-test:${names}`) }],
  })).id;
  const facts = await placementFacts(t, input.legalEntityId);
  facts['worktime.arrangement'] = input.arrangement;
  const start = day(input.start ?? '2024-01-02');
  const drafted = await draftRelationship(t.ctx, { personId, legalEntityId: input.legalEntityId, kind: 'employee', start, contractTerms: { contractType: 'indefinite', weeklyHours: 40 }, facts });
  const failed = drafted.findings.filter(finding => finding.severity === 'error');
  if (failed.length > 0) throw new Error(`The hire has findings: ${JSON.stringify(failed)}`);
  await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: drafted.relationship.version });
  const establishmentId = await testEstablishment(t, input.legalEntityId);
  t.people.addPerson({ personId, name });
  t.people.addRelationship({ relationshipId: drafted.relationship.id, personId, legalEntityId: input.legalEntityId, start, establishmentId, ...(input.managerId ? { managerId: input.managerId } : {}) });
  return { personId, relationshipId: drafted.relationship.id, legalEntityId: input.legalEntityId };
}

let users = 0;

/** A Host User linked to the member's Person, with the Host Permissions given. */
export async function sessionOf(t: TestContext, member: Member, permissions: readonly PermissionCode[]): Promise<TestContext> {
  users += 1;
  const id = `rosters-user-${users}`;
  const user = await t.asUser({ id, name: id }, { permissions: [...permissions] });
  await seen(user);
  await linkPerson((await accessAdministrator(t)).ctx, { userId: user.session.user.id, personId: member.personId, reason: 'Test link' });
  return user;
}

export const PLANNER: readonly PermissionCode[] = ['huvela.self.use', 'huvela.team.use', 'huvela.rosters.plan', 'huvela.rosters.publish', 'huvela.overtime.request', 'huvela.time.acknowledge'];

/** The world, with the test user holding a Grant over everyone for rosters and time. */
export async function rostersWorld(): Promise<RostersWorld> {
  worlds += 1;
  const clock = manualClock(NOW);
  const t = await createTestContext({ permissions: 'all', clock });
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.people.manage', 'huvela.movements.manage', 'huvela.time.view', 'huvela.time.configure', 'huvela.rosters.plan', 'huvela.rosters.publish'] });
  const legalEntityId = await brazilianEntity(t);
  const establishmentId = await testEstablishment(t, legalEntityId);
  const dayTemplate = (await saveShiftTemplate(t.ctx, { code: `dia_${worlds}`, name: 'Dia', content: template('06:00', '14:00') })).id;
  const nightTemplate = (await saveShiftTemplate(t.ctx, { code: `noite_${worlds}`, name: 'Noite', content: template('22:00', '06:00') })).id;
  const rostered = await saveSchedule(t.ctx, { code: `escala_${worlds}`, name: 'Escala', content: { kind: 'rostered' } });
  const pattern = await saveSchedule(t.ctx, { code: `semana_${worlds}`, name: 'Semana', content: { kind: 'pattern', cycle: [dayTemplate, dayTemplate, dayTemplate, dayTemplate, dayTemplate, null, null] } });
  const crewId = (await saveCrew(t.ctx, { establishmentId, code: `turma_${worlds}`, name: 'Turma A', anchorDate: day('2026-11-09'), activeFrom: day('2020-01-01') })).id;
  const manager = await hire(t, { legalEntityId, arrangement: {} });
  const rosteredMember = await hire(t, { legalEntityId, managerId: manager.relationshipId, arrangement: { scheduleId: rostered.id, crewId } });
  const patterned = await hire(t, { legalEntityId, managerId: manager.relationshipId, arrangement: { scheduleId: pattern.id, crewId } });
  const outsider = await hire(t, { legalEntityId, arrangement: { scheduleId: rostered.id, crewId } });
  const managerSession = await sessionOf(t, manager, PLANNER);
  const rosteredSession = await sessionOf(t, rosteredMember, ['huvela.self.use', 'huvela.overtime.request']);
  return { t, clock, legalEntityId, establishmentId, crewId, dayTemplate, nightTemplate, manager, rostered: rosteredMember, patterned, outsider, managerSession, rosteredSession };
}

/** The dates from `from` for `days` days. */
export const dates = (from: string, days: number) => Array.from({ length: days }, (_, index) => LocalDate.addDays(day(from), index));
