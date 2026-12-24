/**
 * The device paths' share of the demo story: the gate kiosk of the Manaus plant enrolled for the
 * Read Confirmation, and the canteen's Notice Screen, which shows the plant's common-area safety
 * rule; loaded with the cast people port.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { NOTICE_SCREEN_CAPABILITY, READ_CONFIRMATION_CAPABILITY, screenFeed } from '../../../server/areas/intranet';
import { castPeoplePort } from '../../../server/demo/cast-people-port';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { demoSeeds } from '../../../server/demo/seeds';
import { story } from '../../../server/demo/story';
import { devices } from '../../../server/kernel/devices';
import { createContext } from '../../../server/kernel/http';
import { providePeoplePort } from '../../../server/kernel/people-port';
import { createTestContext } from '../../support';
import { registerDemoDefaults } from '../../support/demo';
import { privacyDeclarations } from '../../../server/composition';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';

describe('the demo', () => {
  beforeAll(registerDemoDefaults);
  beforeAll(() => registerProcessingDeclarations(privacyDeclarations));
  it('enrols one kiosk and one Notice Screen at the plant, and the screen shows the safety rule', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const host = { session: t.session, database: { driver: 'pglite' as const, db: t.db }, storage: t.storage, jobs: t.jobs };
    const provide = [providePeoplePort(castPeoplePort)];
    const ctx = createContext({ host, clock: t.clock, provide });
    const wanted = new Set<string>(['intranet']);
    for (let grew = true; grew;) {
      grew = false;
      for (const entry of demoSeeds) {
        if (!wanted.has(entry.module) || !entry.demo) continue;
        for (const module of entry.demo.dependsOn) {
          if (!wanted.has(module)) {
            wanted.add(module);
            grew = true;
          }
        }
      }
    }
    const loaded = await loadDemo(ctx, { seeds: demoSeeds.filter(entry => wanted.has(entry.module)) });
    expect(loaded.status).toBe('loaded');
    const s = bindStory(story, { organizationId: t.organization.id, anchor: (loaded as { anchor: never }).anchor });
    const plant = s.establishment('establishment:manaus').id;

    const enrolled = (await devices(ctx, { establishmentId: plant })).items;
    const kiosk = enrolled.find(item => item.kind === 'kiosk');
    const screen = enrolled.find(item => item.kind === 'notice_screen');
    expect(kiosk).toMatchObject({ name: 'Quiosque da portaria', capabilities: [expect.objectContaining({ code: READ_CONFIRMATION_CAPABILITY })] });
    expect(screen).toMatchObject({ name: 'Painel do refeitório', capabilities: [expect.objectContaining({ code: NOTICE_SCREEN_CAPABILITY })] });

    const machine = { id: `device:${screen!.id}`, organizationId: t.organization.id, label: screen!.name, permissions: [] };
    const asScreen = createContext({ host, machine, clock: t.clock, provide });
    const feed = await screenFeed(asScreen, {});
    expect(feed.items.map(item => item.id)).toContain(s.id('intranet:announcement:regras-linha'));
    expect(feed.items.find(item => item.id === s.id('intranet:announcement:regras-linha'))).toMatchObject({ title: 'Regras de segurança da linha de produção' });
  }, 300_000);
});
