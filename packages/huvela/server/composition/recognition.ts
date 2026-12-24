/**
 * Composition registration of the `recognition` area: its registrations (subject kinds,
 * notification types, the removed-text clock, the Inbox source, capabilities, the merge
 * re-pointing), the Home card "Celebrations this week", the `br` pack's registry notes on
 * Celebrations, and the Celebration directory served by the people area's Directory: who the
 * viewer's Directory lists today and the birthday each published there. Run once at boot by the
 * composition root, in a fixed order.
 *
 * The intranet wires `celebrationEventSource` and its own Feed Entry kind for Recognitions from
 * its composition files (`composition/intranet/`).
 */
import { directory } from '../areas/people';
import { celebrationsThisWeek, registerRecognition } from '../areas/recognition';
import { type CelebrationDirectory, type ListedColleague, registerCelebrationDirectory } from '../areas/recognition/ports';
import { registerPortImplementation } from '../kernel/country';
import { HuvelaError } from '../kernel/errors';
import type { Id } from '../kernel/ids';
import { defineHomeCard, registerHomeCard } from '../kernel/nav';
import { brCelebrationNotes } from '../packs/br/recognition';

const PAGE_SIZE = 100;

/** The people area's Directory, read page by page as the viewer sees it today. */
const peopleDirectory: CelebrationDirectory = {
  async listed(ctx, input) {
    const wanted = new Set(input.personIds);
    const out = new Map<Id, ListedColleague>();
    if (wanted.size === 0) return out;
    try {
      for (let page = 1; ; page += 1) {
        const found = await directory(ctx, { page, pageSize: PAGE_SIZE });
        for (const card of found.items) {
          if (wanted.has(card.personId)) out.set(card.personId, { birthday: card.published.birthday ?? null });
        }
        if (page * found.pageSize >= found.total || found.items.length === 0) break;
      }
    }
    catch (error) {
      // A viewer the Directory is closed to sees nobody in it, so no Celebration either.
      if (HuvelaError.is(error, 'no_permission') || HuvelaError.is(error, 'no_access')) return new Map();
      throw error;
    }
    return out;
  },
};

export function register(): void {
  registerRecognition();
  registerCelebrationDirectory(peopleDirectory);
  registerPortImplementation(brCelebrationNotes);
  registerHomeCard(defineHomeCard({
    id: 'recognition.celebrations',
    order: 55,
    permission: 'huvela.recognition.use',
    visible: async ctx => (await celebrationsThisWeek(ctx)).items.length > 0,
    data: async (ctx) => {
      const week = await celebrationsThisWeek(ctx);
      return { from: week.from, to: week.to, items: week.items.slice(0, 8) };
    },
  }));
}
