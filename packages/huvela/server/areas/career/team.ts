import { linkedPersonOf } from '../../kernel/access';
import { defineQuery } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { people } from '../../kernel/people-port';
import { profile } from './profile';
import { careerDenied, careerTeam, careerToday, managerFor } from './profile/access';

export const teamCareer = defineQuery('career.teamCareer', async (ctx, input: { relationshipId?: Id }) => {
  if (!ctx.can('huvela.team.use') || !ctx.can(careerTeam)) throw careerDenied();
  const personId = await linkedPersonOf(ctx);
  if (!personId) return { reports: [], selected: null };
  const on = careerToday(ctx);
  const managers = await people(ctx).relationshipsOf(ctx, { personId, on });
  const managerIds = new Set(managers.map(row => row.relationshipId));
  const reportIds = [...new Set((await Promise.all(managers.map(row => people(ctx).reports(ctx, {
    managerRelationshipId: row.relationshipId, on, depth: 1,
  })))).flat())];
  const anchors = (await Promise.all(reportIds.map(async (relationshipId) => {
    const manager = await managerFor(ctx, relationshipId);
    if (!manager.current || !managerIds.has(manager.current)) return null;
    const row = await people(ctx).employment(ctx, { relationshipId });
    return row && row.personId !== personId && row.start <= on && (!row.end || row.end >= on) ? row : null;
  }))).filter(row => row !== null);
  const names = await people(ctx).displayNames(ctx, { personIds: anchors.map(row => row.personId), purpose: 'everyday' });
  const reports = anchors.flatMap(({ personId, relationshipId }) => {
    const name = names.get(personId);
    return name ? [{ personId, relationshipId, name }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name) || a.relationshipId.localeCompare(b.relationshipId));
  const report = input.relationshipId ? reports.find(row => row.relationshipId === input.relationshipId) : reports[0];
  if (input.relationshipId && !report) throw careerDenied();
  if (!report) return { reports, selected: null };
  const shared = await profile(ctx, { ...report, audience: 'manager' });
  return { reports, selected: { ...report, managerPersonId: personId, shared } };
});
