/**
 * The `br` Country Pack's implementation of `recognition.celebrationNotes`: under the LGPD a
 * published birthday rests on the person's consent (art. 7º, I), given by publishing it in the
 * Directory and withdrawn by unpublishing it; a work anniversary rests on legitimate interest (art.
 * 7º, IX) with an opt-out, after a balancing test the controller records. No rule names birthdays.
 * Not legal advice: both notes await
 * a data-protection specialist.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type CelebrationNotesPort, celebrationNotesPort } from '../../../areas/recognition/ports';
import { br } from '../pack';

const notes: CelebrationNotesPort = {
  notes: () => ({
    birthday: { basis: 'consent', noteKey: 'huvela.recognition.pack_br.birthday_consent' },
    workAnniversary: { basis: 'legitimate_interest', noteKey: 'huvela.recognition.pack_br.anniversary_legitimate_interest' },
  }),
};

/** The registry notes of Celebrations in Brazil. */
export const brCelebrationNotes = implementPort(br, celebrationNotesPort, notes, {
  notes: ['huvela.recognition.pack_br.awaiting_validation'],
});
