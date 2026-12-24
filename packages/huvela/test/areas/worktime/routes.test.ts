/**
 * The routes of the `arrangements` group and their access cases as data: the Host denies without
 * the Permission, and another Organization is not served the catalogue, a record or a person's Time
 * tab. The catalogue is Organization settings (Host Permissions only); the Time tab is read through
 * the access kernel (its population cases are in `arrangements.test.ts`, on real relationships).
 */
import { describe, expect, it } from 'vitest';
import { saveCrew, saveSchedule, saveShiftTemplate } from '../../../server/areas/worktime';
import { LocalTime } from '../../../server/kernel/time';
import catalogueGet from '../../../server/api/huvela/ui/worktime/catalogue.get';
import crewsPost from '../../../server/api/huvela/ui/worktime/crews.post';
import crewPatch from '../../../server/api/huvela/ui/worktime/crews/[id].patch';
import choicesGet from '../../../server/api/huvela/ui/worktime/schedule-choices.get';
import schedulesPost from '../../../server/api/huvela/ui/worktime/schedules.post';
import schedulePatch from '../../../server/api/huvela/ui/worktime/schedules/[id].patch';
import templatesPost from '../../../server/api/huvela/ui/worktime/templates.post';
import templatePatch from '../../../server/api/huvela/ui/worktime/templates/[id].patch';
import timeTabGet from '../../../server/api/huvela/ui/worktime/time-tab.get';
import { type TestContext, describeAccessCases, testLegalEntities } from '../../support';
import { testEstablishment } from '../people/placement';
import { administrator, brazilianEntity, day, hire } from './world';

const content = {
  segments: [
    { kind: 'work', from: { day: 0, time: '08:00:00' }, to: { day: 0, time: '12:00:00' } },
    { kind: 'break', from: { day: 0, time: '12:00:00' }, to: { day: 0, time: '13:00:00' }, durationSeconds: 3600, paid: false, recording: 'punched' },
    { kind: 'work', from: { day: 0, time: '13:00:00' }, to: { day: 0, time: '17:00:00' } },
  ],
  attribution: 'start_date',
  punchWindow: { leadSeconds: 3600, lagSeconds: 3600 },
  holidayTreatment: 'off',
};
const typed = {
  ...content,
  segments: [{ kind: 'work' as const, from: { day: 0 as const, time: LocalTime.parse('08:00') }, to: { day: 0 as const, time: LocalTime.parse('16:00') } }],
  attribution: 'start_date' as const,
  holidayTreatment: 'off' as const,
};

let codes = 0;
const code = (prefix: string) => `${prefix}_${++codes}`;

async function template(t: TestContext) {
  return saveShiftTemplate(t.ctx, { code: code('turno'), name: 'Turno', content: typed });
}

describe('routes: the catalogue', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/catalogue',
    route: catalogueGet,
    arrange: async (t) => {
      await template(t);
      return {};
    },
    anotherOrganization: (response) => {
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ schedules: [], templates: [], crews: [] });
    },
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/templates',
    route: templatesPost,
    arrange: async () => ({ method: 'POST', body: { code: code('novo'), name: 'Novo turno', content } }),
    anotherOrganization: response => expect(response.status).toBe(201),
  });

  describeAccessCases({
    name: 'PATCH /api/huvela/ui/worktime/templates/[id]',
    route: templatePatch,
    arrange: async (t) => {
      const saved = await template(t);
      return { method: 'PATCH', params: { id: saved.id }, headers: { 'if-match': `"${saved.version}"` }, body: { code: saved.code, name: 'Renomeado', content } };
    },
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/schedules',
    route: schedulesPost,
    arrange: async () => ({ method: 'POST', body: { code: code('livre'), name: 'Conforme trabalhado', content: { kind: 'as_worked' } } }),
    anotherOrganization: response => expect(response.status).toBe(201),
  });

  describeAccessCases({
    name: 'PATCH /api/huvela/ui/worktime/schedules/[id]',
    route: schedulePatch,
    arrange: async (t) => {
      const saved = await saveSchedule(t.ctx, { code: code('escala'), name: 'Escala', content: { kind: 'rostered' } });
      return { method: 'PATCH', params: { id: saved.id }, headers: { 'if-match': `"${saved.version}"` }, body: { code: saved.code, name: 'Escala nova', content: { kind: 'rostered' } } };
    },
  });

  describeAccessCases({
    name: 'POST /api/huvela/ui/worktime/crews',
    route: crewsPost,
    arrange: async (t) => {
      const [legalEntityId] = await testLegalEntities(t, 1);
      return { method: 'POST', body: { establishmentId: await testEstablishment(t, legalEntityId!), code: code('turma'), name: 'Turma', anchorDate: '2026-11-09', activeFrom: '2026-01-01' } };
    },
  });

  describeAccessCases({
    name: 'PATCH /api/huvela/ui/worktime/crews/[id]',
    route: crewPatch,
    arrange: async (t) => {
      const [legalEntityId] = await testLegalEntities(t, 1);
      const establishmentId = await testEstablishment(t, legalEntityId!);
      const crew = await saveCrew(t.ctx, { establishmentId, code: code('turma'), name: 'Turma', anchorDate: day('2026-11-09'), activeFrom: day('2026-01-01') });
      return { method: 'PATCH', params: { id: crew.id }, headers: { 'if-match': `"${crew.version}"` }, body: { establishmentId, code: crew.code, name: 'Turma B', anchorDate: '2026-11-10', activeFrom: '2026-01-01' } };
    },
  });

  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/schedule-choices',
    route: choicesGet,
    arrange: async (t) => {
      await saveSchedule(t.ctx, { code: code('escolha'), name: 'Escolha', content: { kind: 'as_worked' } });
      return {};
    },
    anotherOrganization: (response) => {
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ schedules: [], crews: [] });
    },
  });

  it('answers 201 with the first version, and a refusal with the field it names', async () => {
    const t = await administrator();
    const created = await t.request<{ id: string; number: number; version: number }>(templatesPost, { method: 'POST', body: { code: 'rota', name: 'Rota', content } });
    expect(created).toMatchObject({ status: 201, body: { number: 1, version: 1 } });
    const refused = await t.request(templatesPost, { method: 'POST', body: { code: 'rota', name: 'Outra', content } });
    expect(refused).toMatchObject({ status: 422, body: { code: 'domain_rule_violated' } });
    const malformed = await t.request(schedulesPost, { method: 'POST', body: { code: 'x', name: 'X', content: { kind: 'weekly' } } });
    expect(malformed).toMatchObject({ status: 400, body: { code: 'invalid_input' } });
  });
});

describe('routes: the Time tab', () => {
  describeAccessCases({
    name: 'GET /api/huvela/ui/worktime/time-tab',
    route: timeTabGet,
    arrange: async (t) => {
      const worker = await hire(t, { legalEntityId: await brazilianEntity(t) });
      return { query: { personId: worker.personId } };
    },
    anotherOrganization: (response) => {
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ relationships: [] });
    },
  });
});
