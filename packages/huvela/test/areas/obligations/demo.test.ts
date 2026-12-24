/**
 * The `obligations` area's share of the demo story: the register started two months before the
 * anchor at every Legal Entity, the month's obligations of Grupo Taruvel with their evidence, the
 * Organization's own duties waived or found not to apply, and one admission filing left overdue.
 * The whole story is loaded as the development middleware loads it (the cast answers the people
 * port).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { privacyDeclarations } from '../../../server/composition';
import { type ObligationRowView, worklist } from '../../../server/areas/obligations';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { story } from '../../../server/demo/story';
import { type Context, createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext, grantFor } from '../../support';
import { demoSeedsFor, registerDemoDefaults } from '../../support/demo';

let undoDefaults: (() => void) | undefined;
afterAll(() => undoDefaults?.());

let t: TestContext;
let ctx: Context;
let s: ReturnType<typeof bindStory>;
let all: readonly ObligationRowView[];

beforeAll(async () => {
  undoDefaults = registerDemoDefaults();
  registerProcessingDeclarations(privacyDeclarations);
  t = await createTestContext({ permissions: 'all' });
  const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
  ctx = createContext({ host, clock: t.clock, provide: [providePeoplePort(castPeoplePort)] });
  const loaded = await loadDemo(ctx, { seeds: demoSeedsFor('obligations') });
  if (loaded.status !== 'loaded') throw new Error(`The demo story did not load: ${JSON.stringify(loaded)}`);
  s = bindStory(story, { organizationId: t.organization.id, anchor: loaded.anchor });
  await grantFor(t, t, { capabilities: ['huvela.obligations.view'] });
  all = await worklist(ctx, { includeClosed: true });
}, 1_500_000); // The transitive demo includes payroll and benefits.

const month = (offset: number) => LocalDate.addMonths(LocalDate.startOfMonth(s.anchor), offset).slice(0, 7);

describe('the demo\'s obligations', () => {
  it('open the recurring obligations of each Brazilian Legal Entity from two months before the anchor', () => {
    const industria = s.legalEntity('legal-entity:taruvel-industria').id;
    const fgts = all.filter(row => row.legalEntityId === industria && row.definitionCode === 'br.fgts_monthly').map(row => row.periodReference);
    expect(fgts).toEqual(expect.arrayContaining([month(-2), month(-1), month(0)]));
    // Lisbon is served records only: it has the Organization's own duty and none of the Brazil pack's.
    const europa = s.legalEntity('legal-entity:taruvel-europa').id;
    expect(all.filter(row => row.legalEntityId === europa).every(row => row.definitionSource === 'organization')).toBe(true);
  });

  it('tell a delivery on the office\'s word from one with the authority\'s receipt', () => {
    const industria = s.legalEntity('legal-entity:taruvel-industria').id;
    const of = (code: string, period: string) => all.find(row => row.legalEntityId === industria && row.definitionCode === code && row.periodReference === period);
    expect(of('br.fgts_monthly', month(-1))).toMatchObject({ state: 'delivered', evidence: 'claimed' });
    expect(of('br.periodic_closing', month(-1))).toMatchObject({ state: 'fulfilled', evidence: 'receipt' });
  });

  it('close the Organization\'s own duties by hand: one waived, one found not to apply', () => {
    expect(all.filter(row => row.state === 'waived').map(row => row.definitionCode)).toContain('org.insumos_contabilidade');
    expect(all.filter(row => row.state === 'not_applicable').map(row => row.definitionCode)).toContain('org.mapa_ferias_lisboa');
  });

  it('leave the admission filing of the recent hire on trial overdue', () => {
    const trial = s.relationship('relationship:recent-hire-on-trial');
    const admission = all.find(row => row.relationshipId === trial.id && row.definitionCode === 'br.admission_filing');
    expect(admission).toMatchObject({ state: 'open', urgency: 'overdue', personId: trial.personId });
    expect(all.filter(row => row.relationshipId !== null && row.urgency === 'overdue').map(row => row.relationshipId)).toEqual([trial.id]);
  });
});
