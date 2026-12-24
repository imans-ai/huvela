import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind, newId } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { careerConversation } from '../conversations/schema';
import { activeAnchor, actorId, authorizeSelf, careerDenied, careerLens, careerMissing, careerRefused, careerTeam, careerToday, careerManage, inOrganization, managerFor } from './access';
import { type ProfileContent, confirmInterestInput, parts, proposeInterestInput, saveProfileInput, shareProfileInput } from './model';
import { careerProfile as p, careerProfileRevision as r } from './schema';

export const profileKind = defineSubjectKind('career_profile');
type Anchor = Awaited<ReturnType<typeof activeAnchor>>;
const empty = (): ProfileContent => ({ aspiration: null, interests: [], mobility: null, sharing: { hr: {}, manager: {} } });

async function change(ctx: CommandContext, anchor: Anchor, action: string, revise: (current: ProfileContent) => ProfileContent, reviewed = false) {
  const scope = and(inOrganization(ctx, p), eq(p.personId, anchor.personId));
  const [previous] = await ctx.tx.select().from(p).where(scope).for('update');
  ctx.expectVersion(previous?.version ?? 0);
  const content = revise(previous?.content ?? empty());
  const values = { relationshipId: anchor.relationshipId, legalEntityId: anchor.legalEntityId, content,
    reviewedAt: reviewed ? ctx.clock.now() : previous?.reviewedAt ?? null, version: (previous?.version ?? 0) + 1 };
  const [row] = previous
    ? await ctx.tx.update(p).set(values).where(scope).returning()
    : await ctx.tx.insert(p).values({ ...values, organizationId: ctx.organization.id, personId: anchor.personId }).onConflictDoNothing().returning();
  if (!row) throw careerRefused('profile_changed');
  const [snapshot] = await ctx.tx.insert(r).values({ organizationId: ctx.organization.id, personId: row.personId, profileId: row.id, content, version: row.version }).returning({ id: r.id });
  if (!snapshot) throw careerRefused('profile_changed');
  await recordAuditEvent(ctx, { action: `career.profile.${action}`, subject: { kind: profileKind, id: row.id, ...anchor, employmentRelationshipId: anchor.relationshipId },
    changes: [{ table: p, id: row.id, fields: [p.content, p.reviewedAt] }, { table: r, id: snapshot.id, fields: [r.content] }] });
  return { id: row.id, version: row.version };
}

export const saveProfile = defineCommand('career.saveProfile', async (ctx, raw: z.input<typeof saveProfileInput>) => {
  const input = saveProfileInput.parse(raw);
  const anchor = await activeAnchor(ctx, input.relationshipId);
  await authorizeSelf(ctx, anchor);
  return change(ctx, anchor, 'saved', current => ({
    ...current,
    aspiration: input.aspiration === undefined ? current.aspiration : input.aspiration,
    mobility: input.mobility === undefined ? current.mobility : input.mobility,
    interests: [
      ...current.interests.filter(interest => input.interests === undefined || interest.source !== 'self'),
      ...(input.interests ?? (input.interest ? [input.interest] : [])).map(interest => ({ ...interest, id: newId(), source: 'self' as const, state: 'active' as const, recordedBy: actorId(ctx) })),
    ],
  }), true);
});

export const share = defineCommand('career.share', async (ctx, raw: z.input<typeof shareProfileInput>) => {
  const input = shareProfileInput.parse(raw);
  const anchor = await activeAnchor(ctx, input.relationshipId);
  await authorizeSelf(ctx, anchor);
  const manager = input.enabled && input.audience === 'manager' ? (await managerFor(ctx, anchor.relationshipId)).substantive : null;
  if (input.enabled && input.audience === 'manager' && !manager) throw careerRefused('no_current_manager');
  return change(ctx, anchor, 'shared', (current) => {
    let managerShares = { ...current.sharing.manager };
    if (input.audience === 'manager') {
      if (manager) managerShares[input.part] = manager;
      else {
        const { [input.part]: _removed, ...remaining } = managerShares;
        managerShares = remaining;
      }
    }
    const hr = input.audience === 'hr' ? { ...current.sharing.hr, [input.part]: input.enabled } : current.sharing.hr;
    return { ...current, sharing: { hr, manager: managerShares } };
  });
});

export const proposeInterestOnBehalf = defineCommand('career.proposeInterestOnBehalf', async (ctx, raw: z.input<typeof proposeInterestInput>) => {
  const { relationshipId, conversationId, ...interest } = proposeInterestInput.parse(raw);
  const anchor = await activeAnchor(ctx, relationshipId);
  const lens = await careerLens(ctx, anchor.personId, relationshipId);
  if (lens.audience === 'self') throw careerDenied();
  await authorize(ctx, { capability: lens.audience === 'manager' ? careerTeam : careerManage, subject: anchor, classes: ['development'] });
  const actor = await linkedPersonOf(ctx);
  if (!actor) throw careerDenied();
  const c = careerConversation;
  const [conversation] = await ctx.tx.select({ id: c.id }).from(c).where(and(inOrganization(ctx, c), eq(c.id, conversationId),
    eq(c.personId, anchor.personId), eq(c.counterpartId, actor), eq(c.state, 'held')));
  if (!conversation) throw careerMissing('career_conversation');
  const interestId = newId();
  const result = await change(ctx, anchor, 'proposed', current => ({ ...current, interests: [...current.interests, {
    ...interest, id: interestId, state: 'proposed', source: 'on_behalf', recordedBy: actorId(ctx), conversationId,
  }] }));
  return { ...result, interestId };
});

export const confirmInterest = defineCommand('career.confirmInterest', async (ctx, raw: z.input<typeof confirmInterestInput>) => {
  const input = confirmInterestInput.parse(raw);
  const anchor = await activeAnchor(ctx, input.relationshipId);
  await authorizeSelf(ctx, anchor);
  return change(ctx, anchor, 'confirmed', (current) => {
    if (!current.interests.some(interest => interest.id === input.interestId && interest.state === 'proposed')) throw careerMissing('proposed_interest');
    return { ...current, interests: current.interests.map(interest => interest.id === input.interestId
      ? { ...interest, state: input.accept ? 'active' : 'withdrawn' }
      : interest) };
  });
});

export const profile = defineQuery('career.profile', async (ctx, input: { personId: Id; relationshipId?: Id; audience?: 'manager' | 'hr' }) => {
  const relationship = input.relationshipId
    ? await activeAnchor(ctx, input.relationshipId)
    : (await people(ctx).relationshipsOf(ctx, { personId: input.personId, on: careerToday(ctx) }))[0];
  if (!relationship || relationship.personId !== input.personId) return null;
  const lens = await careerLens(ctx, input.personId, relationship.relationshipId, input.audience);
  const [row] = await readWithAccess(ctx, { capability: lens.capability, subjectKind: profileKind, selfOnly: lens.audience === 'self', tables: p,
    subject: { person: p.personId, relationship: p.relationshipId, legalEntity: p.legalEntityId },
    async query({ where, select }) {
      return ctx.tx.select({ id: p.id, version: p.version, content: p.content, reviewedAt: p.reviewedAt, ...select }).from(p)
        .where(and(where, inOrganization(ctx, p), eq(p.personId, input.personId), lens.audience === 'self' ? undefined : eq(p.relationshipId, relationship.relationshipId)));
    },
  });
  if (!row?.content) return null;
  const { sharing, ...content } = row.content;
  const reviewedOn = row.reviewedAt ? Instant.inZone(row.reviewedAt, TimeZone.parse('UTC')).date : null;
  const stale = !reviewedOn || LocalDate.addMonths(reviewedOn, 12) <= careerToday(ctx);
  const mobility = content.mobility ? { ...content.mobility, openToOpportunities: stale ? 'unknown' as const : content.mobility.openToOpportunities } : null;
  const base = { id: row.id, version: row.version, reviewedAt: row.reviewedAt, stale };
  if (lens.audience === 'self') return { ...base, ...content, mobility, sharing };
  const released = parts.filter(part => lens.audience === 'hr' ? sharing.hr[part] : !!lens.manager && sharing.manager[part] === lens.manager);
  if (!released.length) return null;
  return { ...base, ...(released.includes('aspiration') ? { aspiration: content.aspiration } : {}),
    ...(released.includes('interests') ? { interests: content.interests.filter(interest => interest.state === 'active') } : {}),
    ...(released.includes('mobility') ? { mobility } : {}), sharing: undefined };
});

export const myCareer = defineQuery('career.myCareer', async (ctx, _input: Record<string, never>) => {
  const personId = await linkedPersonOf(ctx);
  if (!personId) return { profile: null, relationships: [] };
  const relationships = await people(ctx).relationshipsOf(ctx, { personId, on: careerToday(ctx) });
  return { profile: await profile(ctx, { personId }), relationships: await Promise.all(relationships.map(async (relationship) => {
    const manager = await managerFor(ctx, relationship.relationshipId);
    return { ...relationship, managerPersonId: manager.current ? (await people(ctx).employment(ctx, { relationshipId: manager.current }))?.personId ?? null : null };
  })) };
});
