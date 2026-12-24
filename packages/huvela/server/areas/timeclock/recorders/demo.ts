/**
 * Operation group `recorders`'s part of the `timeclock` area's demo: the Manaus plant's external
 * clock, a conventional time clock (`rep_c`) of a fictional maker ("Relógio Exemplo") with an
 * all-zeros serial, at the plant's Establishment. Its files are generated and imported by the
 * `files` part. The built-in Recorders are created by the punches of the `journal` part. Nothing in
 * it reads as a compliance claim: no registration, no real maker.
 */
import type { DemoStory } from '../../../demo';
import { devices, enrolDevice } from '../../../kernel/devices';
import type { CommandContext } from '../../../kernel/http';
import { KIOSK_PUNCH, bindKiosk } from './kiosk';
import { recorders, saveRecorder } from './recorders';

/** The name the `files` part finds the clock by. */
export const DEMO_PLANT_CLOCK = 'Relógio da portaria — Fábrica Manaus';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const plant = story.establishment('establishment:manaus');
    const name = 'Quiosque da portaria — Fábrica Manaus';
    const kiosks = await devices(ctx, { kind: 'kiosk', establishmentId: plant.id });
    const device = kiosks.items.find(item => item.name === name) ?? (await enrolDevice(ctx, {
      name, kind: 'kiosk', establishmentId: plant.id, capabilities: [KIOSK_PUNCH],
    })).device;
    await bindKiosk(ctx, { deviceId: device.id });
    const existing = (await recorders(ctx, {})).items.find(item => item.name === DEMO_PLANT_CLOCK && item.establishmentId === plant.id);
    if (existing) return;
    await saveRecorder(ctx, {
      legalEntityId: plant.legalEntityId,
      establishmentId: plant.id,
      kind: 'external_device',
      name: DEMO_PLANT_CLOCK,
      classification: 'rep_c',
      externalIdentity: { maker: 'Relógio Exemplo', model: 'RX-1', serial: '00000000000000000', program: null },
    });
  },
};
