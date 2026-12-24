/**
 * The import kernel's share of the demo story: on a demo Organization, the demonstration sheet is
 * offered and two runs are inside their thirty days, one committed and one failed with the row
 * that stopped it.
 */
import { describe, expect, it } from 'vitest';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { getRun, listRuns, listSheets, previewRun } from '../../../server/kernel/import';
import { listWorkLocations } from '../../../server/kernel/structure';
import { createTestContext, grantFor } from '../../support';

describe('the demo story', () => {
  it('has a committed run and a failed run of the demonstration sheet', async () => {
    const t = await createTestContext({ permissions: 'all' });
    // The Import seed only needs Structure. The full story uses a real People port;
    // the stub in this test has no employment facts for the Reorganization batch.
    await loadDemo(t.ctx, { seeds: demoSeeds.filter(entry => entry.module === 'structure' || entry.module === 'import') });
    await grantFor(t, t, { capabilities: ['huvela.import.prepare'] });
    expect((await listSheets(t.ctx, {})).map(sheet => sheet.code)).toContain('import.remote_work_locations');

    // Other modules' demos add runs of their own sheets: this module's are those of its
    // demonstration sheet.
    const runs = (await listRuns(t.ctx, { pageSize: 100 })).items.filter(run => run.fileNames.every(name => name.startsWith('import.remote_work_locations')));
    expect(runs.map(run => run.state).sort()).toEqual(['committed', 'failed']);
    for (const run of runs) expect(run.disposal).toMatchObject({ disposedAt: null, overdue: false });

    const committed = await getRun(t.ctx, { runId: runs.find(run => run.state === 'committed')!.id });
    expect(committed).toMatchObject({ counts: { rows: 2, create: 2 }, createdRecords: 2, can: { revert: true } });
    const failed = await getRun(t.ctx, { runId: runs.find(run => run.state === 'failed')!.id });
    expect(failed.failure).toMatchObject({ stage: 'commit', code: 'plan_changed', sheet: 'import.remote_work_locations', line: 2 });
    expect((await previewRun(t.ctx, { runId: failed.id })).rows).toEqual([expect.objectContaining({ action: 'create', values: expect.objectContaining({ name: 'Equipa remota do Porto' }) })]);

    // Enough runs for the list to page and filter, none of the others committed.
    const all = await listRuns(t.ctx, { pageSize: 100 });
    expect(all.total).toBeGreaterThanOrEqual(30);
    const others = all.items.filter(run => run.fileNames.every(name => name.startsWith('locais-remotos-')));
    expect(new Set(others.map(run => run.state))).toEqual(new Set(['draft', 'validated']));
    expect(others.filter(run => run.counts.errors > 0)).not.toHaveLength(0);
    expect((await listRuns(t.ctx, { state: ['draft'] })).total).toBeGreaterThanOrEqual(9);

    // The review shows every step of the run page.
    const review = all.items.filter(run => run.fileNames.every(name => name.startsWith('equipes-remotas-revisao')));
    const waiting = await getRun(t.ctx, { runId: review.find(run => run.state === 'draft')!.id });
    expect(waiting.files[0]).toMatchObject({
      header: ['Nome [name]', 'País [country]', 'Fuso'],
      columns: ['name', 'country', null],
      problems: [{ code: 'required_unmapped', column: 'time_zone' }],
    });
    expect(waiting.files[0]!.samples?.[0]).toEqual({ values: ['Equipe remota do Recife', 'Equipa remota do Porto', 'Equipa remota de Lisboa'], withheld: null });
    const validated = review.find(run => run.state === 'validated')!;
    expect(validated.counts).toMatchObject({ rows: 15, errors: 10, update: 2, unchanged: 1, create: 2 });
    const preview = await previewRun(t.ctx, { runId: validated.id });
    expect(preview.sheets[0]!.problems.map(problem => [problem.code, problem.count])).toEqual([
      ['huvela.import.demo_sheet.issues.time_zone', 4],
      ['required', 3],
      ['too_long', 3],
    ]);
    const updates = await previewRun(t.ctx, { runId: validated.id, filter: 'update' });
    expect(updates.rows.map(row => row.changes)).toContainEqual({ time_zone: { from: 'America/Recife', to: 'America/Fortaleza' } });

    const remote = (await listWorkLocations(t.ctx, {})).filter(location => location.kind === 'remote' && location.establishmentId === null);
    expect(remote.map(location => location.name).sort()).toEqual(['Equipa remota de Lisboa', 'Equipa remota do Porto', 'Equipe remota do Recife']);
  }, 120_000);
});
