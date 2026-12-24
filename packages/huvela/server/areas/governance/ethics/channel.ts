/**
 * The Ethics channel itself: one per Organization, serving every Legal Entity of it (a group shares
 * its channel), with the address where a person reports and whether it is receiving Ethics
 * Referrals.
 *
 * - `ethicsChannel` and `saveEthicsChannel`: the handlers' setting (`huvela.ethics.handle`).
 * - `ethicsChannelStatus(ctx, { legalEntityId })`: the status read for the harassment-prevention
 *   duty's evidence slot and for the areas that point a person to the channel. It needs no
 *   Permission and returns no case data: whether the channel is configured and receiving, and its
 *   address. The Legal Entity is checked, so a per-entity channel can answer here later without
 *   changing the callers.
 */
import { eq, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import type { Instant } from '../../../kernel/time';
import { refuse } from '../errors';
import { ETHICS_HANDLE, actorId, requirePermission } from '../permissions';
import { text, userNames } from '../shared';
import { CHANNEL_ADDRESS_MAX, type ChannelStatus, channelStatus } from './domain/ethics';
import { ethicsChannelKind } from './kinds';
import { governanceEthicsChannel } from './schema';

export interface EthicsChannelView {
  readonly id: Id;
  readonly address: string;
  readonly receiving: boolean;
  readonly updatedAt: Instant;
  readonly updatedByName: string | null;
  readonly version: number;
}

export interface SaveEthicsChannelInput {
  readonly address: string;
  readonly receiving: boolean;
}

type ChannelRow = typeof governanceEthicsChannel.$inferSelect;

/** The Organization's channel row, or `null`. */
export async function channelRow(ctx: OperationContext): Promise<ChannelRow | null> {
  const [row] = await ctx.tx.select().from(governanceEthicsChannel).where(eq(governanceEthicsChannel.organizationId, ctx.organization.id));
  return row ?? null;
}

async function viewOf(ctx: OperationContext, row: ChannelRow): Promise<EthicsChannelView> {
  const names = await userNames(ctx, [row.updatedBy]);
  return {
    id: row.id,
    address: row.address,
    receiving: row.receiving,
    updatedAt: row.updatedAt,
    updatedByName: names.get(row.updatedBy) ?? null,
    version: row.version,
  };
}

/** Writes the channel with its audit event; the command and the demo seed come here. */
export async function saveChannel(ctx: CommandContext, input: SaveEthicsChannelInput): Promise<ChannelRow> {
  const address = text(input.address);
  if (address === null) throw refuse('invalid_input', 'ethics_address_required', ['address']);
  if (address.length > CHANNEL_ADDRESS_MAX) throw refuse('invalid_input', 'ethics_address_too_long', ['address']);
  const [existing] = await ctx.tx.select().from(governanceEthicsChannel)
    .where(eq(governanceEthicsChannel.organizationId, ctx.organization.id))
    .for('update');
  ctx.expectVersion(existing?.version ?? 0);
  const values = { address, receiving: input.receiving, updatedAt: ctx.clock.now(), updatedBy: actorId(ctx) };
  const [row] = existing
    ? await ctx.tx.update(governanceEthicsChannel)
        .set({ ...values, version: sql`${governanceEthicsChannel.version} + 1` })
        .where(eq(governanceEthicsChannel.id, existing.id))
        .returning()
    : await ctx.tx.insert(governanceEthicsChannel).values({ organizationId: ctx.organization.id, ...values }).returning();
  await recordAuditEvent(ctx, {
    action: existing ? 'governance.ethics_channel.changed' : 'governance.ethics_channel.configured',
    subject: { kind: ethicsChannelKind, id: row!.id },
    changes: [{
      table: governanceEthicsChannel,
      id: row!.id,
      fields: [
        { column: governanceEthicsChannel.address, from: existing?.address ?? null, to: address },
        { column: governanceEthicsChannel.receiving, from: existing?.receiving ?? null, to: input.receiving },
      ],
    }],
  });
  return row!;
}

/** The Organization's channel as its handlers set it; `null` until configured. */
export const ethicsChannel = defineQuery('governance.ethicsChannel', async (ctx, _input: Record<string, never>): Promise<{ channel: EthicsChannelView | null }> => {
  requirePermission(ctx, ETHICS_HANDLE);
  const row = await channelRow(ctx);
  return { channel: row ? await viewOf(ctx, row) : null };
});

/** Configures or changes the channel: its address and whether it is receiving referrals (send the version, 0 the first time). */
export const saveEthicsChannel = defineCommand('governance.saveEthicsChannel', async (ctx, input: SaveEthicsChannelInput): Promise<EthicsChannelView> => {
  requirePermission(ctx, ETHICS_HANDLE);
  return viewOf(ctx, await saveChannel(ctx, input));
});

/** Whether a channel is configured and receiving for a Legal Entity, and its address; no case data. */
export const ethicsChannelStatus = defineQuery('governance.ethicsChannelStatus', async (ctx, input: { legalEntityId: Id }): Promise<ChannelStatus> => {
  await getLegalEntity(ctx, { id: input.legalEntityId });
  return channelStatus(await channelRow(ctx));
});
