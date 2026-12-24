/**
 * The demo marker: an Organization the demo story was loaded into is a demo Organization, and a
 * demo Organization never transmits anything externally. The marker also stores the anchor date the
 * story's dates are relative to.
 *
 * The demo runner (development only) is the only writer. What production reads is
 * `isDemoOrganization`, which every port that could transmit externally asks first.
 */
import { eq } from 'drizzle-orm';
import { recordAuditEvent } from '../audit';
import { type Context, type OperationContext, defineCommand, defineQuery } from '../http';
import { defineSubjectKind, subjectKinds } from '../ids';
import type { LocalDate } from '../time';
import { seedingDemoMarker } from './schema';

/** The subject kind of the marker in the audit trail; registered by this module the first time it marks. */
const DEMO_MARKER = defineSubjectKind('seeding_demo_marker');

export interface DemoMarker {
  readonly anchor: LocalDate;
  /** The demo group's display name, for screens that greet a demo Organization (Home). */
  readonly groupName: string;
  readonly storyVersion: number;
}

/** The demo marker of the context's Organization, or `null` when it is not a demo Organization. */
export const demoMarker = defineQuery('seeding.demoMarker', async (ctx, _input: Record<string, never>): Promise<DemoMarker | null> => {
  const [row] = await ctx.tx.select({ anchor: seedingDemoMarker.anchorDate, groupName: seedingDemoMarker.groupName, storyVersion: seedingDemoMarker.storyVersion })
    .from(seedingDemoMarker)
    .where(eq(seedingDemoMarker.organizationId, ctx.organization.id));
  return row ?? null;
});

/**
 * Whether the context's Organization holds the demo story. A port that sends anything outside
 * Huvela (e-mail, a filing, a signature provider, a webhook) refuses when this is true, so fictional
 * data can never leak into a real system.
 */
export async function isDemoOrganization(ctx: Context): Promise<boolean> {
  return (await demoMarker(ctx, {})) !== null;
}

/**
 * Marks the context's Organization as a demo Organization with its anchor date. For the demo
 * runner only, inside its transaction; a second mark of the same Organization fails.
 */
export const markDemoOrganization = defineCommand('seeding.markDemoOrganization', async (ctx, input: DemoMarker): Promise<void> => {
  const [row] = await ctx.tx.insert(seedingDemoMarker)
    .values({ organizationId: ctx.organization.id, anchorDate: input.anchor, groupName: input.groupName, storyVersion: input.storyVersion })
    .returning({ id: seedingDemoMarker.id });
  await recordAuditEvent(ctx, {
    action: 'seeding.demo_marker.created',
    subject: { kind: subjectKinds.register(DEMO_MARKER, 'seeding'), id: row!.id },
    changes: [{
      table: seedingDemoMarker,
      id: row!.id,
      fields: [
        { column: seedingDemoMarker.anchorDate, to: input.anchor },
        { column: seedingDemoMarker.groupName, to: input.groupName },
      ],
    }],
  });
});

/** Answers whether the Organization already holds data of one kind (the structure module: "has a Legal Entity"). */
export type ExistingDataProbe = (ctx: OperationContext) => Promise<boolean>;

const probes = new Map<string, ExistingDataProbe>();

/**
 * Registers a probe the demo runner asks before loading the story: the story is loaded only into
 * an Organization where every probe says no. Called from a module's composition file. Returns the
 * unregistration, for tests.
 */
export function registerExistingDataProbe(name: string, probe: ExistingDataProbe): () => void {
  probes.set(name, probe);
  return () => {
    if (probes.get(name) === probe) probes.delete(name);
  };
}

/** The names of the probes that found data in the context's Organization; empty when it holds none. */
export const existingData = defineQuery('seeding.existingData', async (ctx, _input: Record<string, never>): Promise<string[]> => {
  const found: string[] = [];
  for (const [name, probe] of probes) {
    if (await probe(ctx)) found.push(name);
  }
  return found;
});
