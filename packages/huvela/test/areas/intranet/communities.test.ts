import { and, eq } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { approveModerationAccess, confirmGuidelines, createSpace, decideJoinRequest, decideSpaceRequest, exportSpace, feed, invite, join, leave, openModerationAccess, publication, readModerationAccess, savePost, setSpaceLevel, setSpaceRole, space, spacesAdmin } from '../../../server/areas/intranet';
import { accessLog } from '../../../server/kernel/audit/schema';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import { expectAuditEvent } from '../../support';
import { world } from './world';

it('keeps closed membership private and lists the orphan after its last owner leaves', async () => {
  const w = await world();
  const ana = await w.user('ana');
  const bia = await w.user('bia');
  const proposed = await createSpace(ana.ctx, { name: 'Clube de leitura', mode: 'closed' });
  expect(proposed.status).toBe('requested');
  const created = await decideSpaceRequest(w.comms.ctx, { id: proposed.id, approve: true }, { expectedVersion: 1 });
  const id = created.spaceId!;
  expect(await space(bia.ctx, { id })).toMatchObject({ membership: null, owners: [], canRead: false });
  const pending = await join(bia.ctx, { id });
  expect(pending.membership).toBe('requested');
  await expect(decideJoinRequest(bia.ctx, { id, personId: w.people.bia.personId, approve: true }, { expectedVersion: pending.version })).rejects.toMatchObject({ code: 'no_access' });
  await decideJoinRequest(ana.ctx, { id, personId: w.people.bia.personId, approve: true }, { expectedVersion: pending.version });
  expect(await space(bia.ctx, { id })).toMatchObject({ membership: 'member', canRead: true });
  await expectAuditEvent(w.t, { action: 'intranet.space.orphaned', subject: { kind: 'intranet_space', id } }, () => leave(ana.ctx, { id }));
  expect((await spacesAdmin(w.comms.ctx, {})).items).toContainEqual(expect.objectContaining({ id, state: 'orphaned', size: 1 }));
});

it('requires an independent privacy officer and revokes access at expiry', async () => {
  const clock = manualClock(Instant.parse('2026-11-16T13:00:00Z'));
  const w = await world({ clock });
  const community = await createSpace(w.comms.ctx, { name: 'Jardinagem', mode: 'closed' });
  await confirmGuidelines(w.comms.ctx, { version: 1 });
  const post = await savePost(w.comms.ctx, { spaceId: community.id, bodyHtml: '<p>Plantio na sexta.</p>' });
  const outsider = await w.user('caio');
  await expect(publication(outsider.ctx, { id: post.id })).rejects.toMatchObject({ code: 'not_found' });
  await expect(feed(outsider.ctx, { spaceId: community.id })).rejects.toMatchObject({ code: 'not_found' });
  const reviewer = await w.user('bia', ['huvela.intranet.moderation_access']);
  const officer = await w.user('ana', ['huvela.intranet.moderation_approve']);
  const opened = await openModerationAccess(reviewer.ctx, { spaceId: community.id, purpose: 'legal', reason: 'Pedido judicial', reference: 'CASE-1', from: LocalDate.parse('2026-11-01'), to: LocalDate.parse('2026-11-16') });
  await expect(readModerationAccess(reviewer.ctx, { id: opened.id })).rejects.toMatchObject({ code: 'no_access' });
  await expect(approveModerationAccess(reviewer.ctx, { id: opened.id })).rejects.toMatchObject({ code: 'no_permission' });
  await expectAuditEvent(w.t, { action: 'intranet.moderation_access.approved' }, () => approveModerationAccess(officer.ctx, { id: opened.id }, { expectedVersion: opened.version }));
  expect(await readModerationAccess(reviewer.ctx, { id: opened.id })).toMatchObject({ space: { name: 'Jardinagem' }, items: [{ id: post.id, variants: [{ bodyHtml: '<p>Plantio na sexta.</p>' }], comments: [] }] });
  await expect(exportSpace(reviewer.ctx, { id: opened.id })).rejects.toMatchObject({ code: 'no_access' });
  const logs = await w.t.db.select().from(accessLog).where(and(eq(accessLog.organizationId, w.t.organization.id), eq(accessLog.rule, 'intranet.moderation_access')));
  expect(logs).toMatchObject([{ access: 'read', reason: `${opened.id}: Pedido judicial` }]);
  clock.set(Instant.parse('2026-11-30T13:00:00Z'));
  await expect(readModerationAccess(reviewer.ctx, { id: opened.id })).rejects.toMatchObject({ code: 'no_access' });
});

it('accepts an invitation, versions roles and keeps a surviving owner in charge', async () => {
  const w = await world();
  const bia = await w.user('bia');
  const outside = await w.user('agency');
  const { id } = await createSpace(w.comms.ctx, { name: 'Clube de caminhada', mode: 'closed' });
  await expect(join(outside.ctx, { id })).rejects.toMatchObject({ code: 'no_access' });
  const invited = await invite(w.comms.ctx, { id, personId: w.people.bia.personId }, { expectedVersion: 1 });
  expect(await space(bia.ctx, { id })).toMatchObject({ membership: 'invited', canRead: false });
  const member = await join(bia.ctx, { id }, { expectedVersion: invited.version });
  await expect(setSpaceRole(w.comms.ctx, { id, personId: w.people.bia.personId, role: 'owner' }, { expectedVersion: invited.version })).rejects.toMatchObject({ code: 'version_conflict' });
  const promoted = await setSpaceRole(w.comms.ctx, { id, personId: w.people.bia.personId, role: 'owner' }, { expectedVersion: member.version });
  const level = await setSpaceLevel(bia.ctx, { id, level: 'muted' }, { expectedVersion: promoted.version });
  await leave(w.comms.ctx, { id }, { expectedVersion: level.version });
  expect(await space(bia.ctx, { id })).toMatchObject({ state: 'active', owners: [{ personId: w.people.bia.personId }], members: null });
});
