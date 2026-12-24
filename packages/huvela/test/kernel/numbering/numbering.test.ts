/**
 * `nextNumber` on the in-memory database: numbers per series and scope, never duplicated, kept
 * apart per Organization.
 */
import { describe, expect, it } from 'vitest';
import { defineCommand } from '../../../server/kernel/http';
import { defineNumberSeries, nextNumber, raiseNumberSeries } from '../../../server/kernel/numbering';
import { createTestContext, recordTestAuditEvent } from '../../support';

const protocol = defineNumberSeries({ code: 'test.protocol', scope: ['year'], format: '{year}/{seq:5}' });
const registration = defineNumberSeries({ code: 'test.registration', format: 'R{seq}', start: 1000 });

const take = defineCommand('test.take', async (ctx, input: { year?: number }) => {
  await recordTestAuditEvent(ctx);
  return input.year === undefined ? nextNumber(ctx, registration, {}) : nextNumber(ctx, protocol, { year: input.year });
});

const raise = defineCommand('test.raise', async (ctx, input: { year?: number; atLeast: number }) => {
  await recordTestAuditEvent(ctx);
  if (input.year === undefined) await raiseNumberSeries(ctx, registration, {}, input.atLeast);
  else await raiseNumberSeries(ctx, protocol, { year: input.year }, input.atLeast);
});

describe('a number series', () => {
  it('counts from its start in each scope', async () => {
    const t = await createTestContext();
    expect(await take(t.ctx, { year: 2026 })).toBe('2026/00001');
    expect(await take(t.ctx, { year: 2026 })).toBe('2026/00002');
    expect(await take(t.ctx, { year: 2027 })).toBe('2027/00001');
    expect(await take(t.ctx, {})).toBe('R1000');
    expect(await take(t.ctx, {})).toBe('R1001');
  });

  it('never gives concurrent callers the same number', async () => {
    const t = await createTestContext();
    const numbers = await Promise.all(Array.from({ length: 25 }, () => take(t.ctx, { year: 2026 })));
    expect(new Set(numbers).size).toBe(25);
    expect([...numbers].sort()).toEqual(Array.from({ length: 25 }, (_, i) => `2026/${String(i + 1).padStart(5, '0')}`));
  });

  it('counts separately for each Organization', async () => {
    const t = await createTestContext();
    const other = await t.otherOrganization();
    expect(await take(t.ctx, { year: 2026 })).toBe('2026/00001');
    expect(await take(other.ctx, { year: 2026 })).toBe('2026/00001');
    expect(await take(t.ctx, { year: 2026 })).toBe('2026/00002');
  });

  it('continues above a number given by hand, and is never lowered', async () => {
    const t = await createTestContext();
    expect(await take(t.ctx, { year: 2026 })).toBe('2026/00001');
    await raise(t.ctx, { year: 2026, atLeast: 41 });
    expect(await take(t.ctx, { year: 2026 })).toBe('2026/00042');
    await raise(t.ctx, { year: 2026, atLeast: 7 });
    expect(await take(t.ctx, { year: 2026 })).toBe('2026/00043');
    await raise(t.ctx, { year: 2030, atLeast: 9 });
    expect(await take(t.ctx, { year: 2030 })).toBe('2030/00010');
    await raise(t.ctx, { atLeast: 3 });
    expect(await take(t.ctx, {})).toBe('R1000');
  });
});
