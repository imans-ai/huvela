/**
 * Operation group `screens`'s part of the `intranet` area's demo: the device paths at the Manaus
 * plant. The administrator persona enrols the gate kiosk for the kiosk Read Confirmation (through
 * the `devices` kernel) and the canteen's Notice Screen (through `enrolNoticeScreen`), which shows
 * the plant's common-area safety rule. Their credentials are shown once and dropped: no real Device
 * holds them.
 *
 * Not here: Worker PINs. The one-time code is handed over by someone whose Grant of
 * `huvela.devices.manage` covers the worker, and no demo Grant holds that capability, so the
 * Follow-up List's "kiosk only" appears once HR hands an operator without a sign-in a code.
 */
import type { DemoStory } from '../../../demo';
import { PERSONA_USER_PREFIX } from '../../../kernel/access';
import { enrolDevice } from '../../../kernel/devices';
import { type CommandContext, withActor } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { READ_CONFIRMATION_CAPABILITY } from '../announcements/kiosk';
import { enrolNoticeScreen } from './screens';

function nameOf(story: DemoStory, personId: Id): string {
  const person = story.persons.find(item => item.id === personId);
  return person ? `${(person.socialName ?? person.civilName).given} ${(person.socialName ?? person.civilName).family}` : 'Pessoa';
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const administrator = story.persona('administrator');
    const admin = withActor(ctx, { kind: 'user', userId: `${PERSONA_USER_PREFIX}administrator`, name: nameOf(story, administrator.personId) }, ['huvela.devices.manage', 'huvela.intranet.configure']);
    const plant = story.establishment('establishment:manaus').id;
    await enrolDevice(admin, { name: 'Quiosque da portaria', establishmentId: plant, kind: 'kiosk', capabilities: [READ_CONFIRMATION_CAPABILITY] });
    await enrolNoticeScreen(admin, { name: 'Painel do refeitório', establishmentId: plant, locale: 'pt-br', rotationSeconds: 20 });
  },
};
