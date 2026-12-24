import { describe, expect, it } from 'vitest';
import type { PerformanceResults, ResultUseInput } from '../../../server/areas/performance/ports';
import type { Context } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import type { Instant } from '../../../server/kernel/time';

/** Use the same fixture contract for a consumer fake and the performance adapter. */
export function describePerformanceResultsContract(port: PerformanceResults, arrange: () => Promise<{
  ctx: Context;
  asOf: Instant;
  releasedRelationship: Id;
  unreleasedRelationship: Id;
  openContest: () => Promise<void>;
  use: ResultUseInput;
}>) {
  describe('PerformanceResults contract', () => {
    it('signals only released results, marks open contests, and records each reference once', async () => {
      const f = await arrange();
      const input = { asOf: f.asOf, relationshipIds: [f.releasedRelationship, f.unreleasedRelationship] };
      const first = await port.releasedResults(f.ctx, input);
      expect(first.get(f.unreleasedRelationship)).toBeNull();
      expect(first.get(f.releasedRelationship)).toMatchObject({ resultVersionId: f.use.resultVersionId, sourceRef: f.use.resultVersionId, contested: false });
      expect(first.get(f.releasedRelationship)?.band).toMatchObject({ code: expect.any(String), rank: expect.any(Number), label: expect.any(Object) });
      expect(first.get(f.releasedRelationship)).not.toHaveProperty('explanation');
      expect(first.get(f.releasedRelationship)).not.toHaveProperty('computedValue');
      await f.openContest();
      expect((await port.releasedResults(f.ctx, input)).get(f.releasedRelationship)?.contested).toBe(true);
      expect(await port.recordUse(f.ctx, f.use)).toEqual({ resultVersionId: f.use.resultVersionId, recorded: true });
      expect(await port.recordUse(f.ctx, f.use)).toEqual({ resultVersionId: f.use.resultVersionId, recorded: false });
    });
  });
}
