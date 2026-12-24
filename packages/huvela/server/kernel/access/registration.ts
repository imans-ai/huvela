/**
 * What the access module registers at boot, called from its composition file: the shared
 * capabilities `huvela.self.use` and `huvela.team.use` with their derived rules, the subject kinds
 * of its records and Home's cards: the first-run card, shown to whoever may claim the administrator
 * profile on an Organization that has never had a Grant, and the demo personas card; the handler of
 * its due work, the expiry warning of a Designated Reviewer's Grant; and how its person–user links
 * move when two Persons are merged.
 */
import { subjectKinds } from '../ids';
import { demoEnabled } from '../http';
import { defineHomeCard, registerDemoViewerName, registerHomeCard } from '../nav';
import { registerMergeRepoint } from '../people-port';
import { registerWorkHandler } from '../scheduler';
import { isDemoOrganization } from '../seeding';
import { registerSharedCapabilities } from './capabilities';
import { accessContext } from './context';
import { hasAnyGrant } from './grants';
import { accessGrantKind, accessProfileKind, accessSeenUserKind, personUserLinkKind } from './kinds';
import { accessMergeRepoint } from './merge';
import { personaChoices } from './persona';
import { designatedReviewerExpiring, warnExpiry } from './work';

const claimCard = defineHomeCard({
  id: 'access.claim',
  order: 6,
  permission: 'huvela.access.manage',
  visible: async (ctx) => {
    // Asking for the context also records the signed-in user as seen.
    const context = await accessContext(ctx);
    return context.userId !== null && !(await hasAnyGrant(ctx));
  },
});

/**
 * On a demo Organization the signed-in user sees people's data only as one of the story's personas:
 * this card says so and lists them, with the one in use marked.
 */
const personasCard = defineHomeCard({
  id: 'access.personas',
  order: 4,
  permission: 'huvela.demo.switch',
  visible: ctx => demoEnabled() && ctx.actor.kind === 'user' && isDemoOrganization(ctx),
  data: async (ctx) => {
    const choices = await personaChoices(ctx, {});
    return { personas: choices.map(choice => ({ key: choice.key, name: choice.personName ?? choice.name, current: choice.current })) };
  },
});

async function personaViewerName(ctx: Parameters<typeof personaChoices>[0]): Promise<string | null> {
  const current = (await personaChoices(ctx, {})).find(choice => choice.current);
  return current?.personName ?? current?.name ?? null;
}

/**
 * Home is the one request every signed-in user makes: asking for the access context there records
 * them as seen, so an administrator can link them or give them a Grant. It shows no card.
 */
const seenCard = defineHomeCard({
  id: 'access.seen',
  order: 999,
  visible: async (ctx) => {
    await accessContext(ctx);
    return false;
  },
});

export function registerAccess(): void {
  registerSharedCapabilities();
  subjectKinds.register(accessProfileKind, 'access');
  subjectKinds.register(accessGrantKind, 'access');
  subjectKinds.register(personUserLinkKind, 'access');
  subjectKinds.register(accessSeenUserKind, 'access');
  registerHomeCard(claimCard);
  registerHomeCard(personasCard);
  registerHomeCard(seenCard);
  registerDemoViewerName(personaViewerName);
  registerWorkHandler(designatedReviewerExpiring, (ctx, work) => warnExpiry(ctx, work.payload));
  registerMergeRepoint(accessMergeRepoint);
}
