import { createHash } from 'node:crypto';
import { and, asc, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import { HuvelaError } from '../../../kernel/errors';
import { covers } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { timeclockRecorder } from '../recorders/schema';
import { sourceFileContent } from './imports';
import { timeclockSourceFile } from './schema';

/** Original external files are unchanged; an overlapping file is included whole, never sliced. */
export async function inspectionAfdFiles(ctx: OperationContext, input: { legalEntityId: Id; establishmentId: Id; from: LocalDate; to: LocalDate }) {
  if (!ctx.can('huvela.timeclock.inspect')) throw new HuvelaError('no_permission');
  if (!await covers(ctx, { capability: 'huvela.timeclock.inspect', classes: ['time', 'directory', 'personal_identity'], scope: { legalEntityIds: [input.legalEntityId] } })) {
    throw new HuvelaError('no_access');
  }
  const r = timeclockRecorder;
  const f = timeclockSourceFile;
  const rows = await ctx.tx.select({ id: f.id }).from(f)
    .innerJoin(r, and(eq(r.organizationId, f.organizationId), eq(r.id, f.recorderId)))
    .where(and(eq(f.organizationId, ctx.organization.id), eq(f.legalEntityId, input.legalEntityId),
      or(eq(f.establishmentId, input.establishmentId), isNull(f.establishmentId)),
      inArray(r.classification, ['rep_c', 'rep_a']), lte(f.fileFrom, input.to), gte(f.fileTo, input.from)))
    .orderBy(asc(f.fileFrom), asc(f.id));
  return Promise.all(rows.map(async ({ id }) => {
    const file = await sourceFileContent(ctx, { sourceFileId: id });
    if (createHash('sha256').update(Buffer.from(file.content, 'base64')).digest('hex') !== file.contentHash) {
      throw new HuvelaError('domain_rule_violated', { details: { rule: 'inspection_source_hash_mismatch' } });
    }
    return { id, ...file };
  }));
}
