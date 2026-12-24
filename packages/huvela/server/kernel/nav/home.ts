/**
 * Home cards: each module contributes cards to `/huvela`, and one query says which the viewer gets.
 * The server half of a card is its rule: who sees it and what data it shows. The client half (the
 * component) is declared in the module's client entry under the same id.
 */
import type { PermissionCode } from '@imans/app-kit';
import { type OperationContext, defineQuery } from '../http';
import { demoMarker } from '../seeding';

/** A JSON value a card component receives as its `data`. */
export type HomeCardData = string | number | boolean | null | readonly HomeCardData[] | { readonly [key: string]: HomeCardData };

/** The server half of a Home card. */
export interface HomeCardRule {
  /** `<module>.<card>`, the same id as the card's component in the module's client entry. */
  readonly id: string;
  /** Position on Home; `0` is the welcome card. Cards without one follow, in registration order. */
  readonly order?: number;
  /** The Host Permission the viewer must hold. Checked before `visible`. */
  readonly permission?: PermissionCode;
  /**
   * Whether this viewer gets the card, asked inside the Home query's transaction. Ask the
   * module's own lens query ("do I have reports today?"), never a specialist query with a filter.
   */
  readonly visible?: (ctx: OperationContext) => boolean | Promise<boolean>;
  /** What the card shows. Keep it small: Home makes one request for every card. */
  readonly data?: (ctx: OperationContext) => HomeCardData | Promise<HomeCardData>;
}

/** One card the viewer gets. */
export interface HomeCardView {
  readonly id: string;
  readonly data: HomeCardData;
}

export interface HomeCardsView {
  readonly cards: readonly HomeCardView[];
}

const CARD_ID = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/;

/** Types and checks a card's rule. */
export function defineHomeCard(rule: HomeCardRule): HomeCardRule {
  if (!CARD_ID.test(rule.id)) throw new Error(`Home card id ${rule.id} must be <module>.<card>, such as tasks.mine`);
  return Object.freeze({ ...rule });
}

type DemoViewerName = (ctx: OperationContext) => Promise<string | null>;
let demoViewerName: DemoViewerName | undefined;

/** Registers the source of the demo viewer's display name, without changing the request actor. */
export function registerDemoViewerName(resolve: DemoViewerName): void {
  if (demoViewerName && demoViewerName !== resolve) throw new Error('The demo viewer name source is already registered');
  demoViewerName = resolve;
}

/**
 * The welcome card: every viewer gets it, first. It names the Organization, or the demo group on
 * a demonstration Organization, and says when the data is fictional.
 */
const welcome = defineHomeCard({
  id: 'nav.welcome',
  order: 0,
  data: async (ctx) => {
    const demo = await demoMarker(ctx, {});
    return {
      name: demo?.groupName ?? ctx.organization.name,
      viewerName: ctx.actor.kind === 'user' ? (demo ? await demoViewerName?.(ctx) : null) ?? ctx.actor.name : null,
      demo: demo !== null,
    };
  },
});

const registered = new Map<string, HomeCardRule>([[welcome.id, welcome]]);

/**
 * Adds a card's rule to Home. Called once from the module's composition file. Registering the same
 * rule again does nothing; another rule with a taken id is refused. Returns the unregistration,
 * for tests.
 */
export function registerHomeCard(rule: HomeCardRule): () => void {
  const taken = registered.get(rule.id);
  if (taken && taken !== rule) throw new Error(`Home card ${rule.id} is registered twice`);
  registered.set(rule.id, rule);
  return () => {
    if (rule !== welcome && registered.get(rule.id) === rule) registered.delete(rule.id);
  };
}

async function shows(ctx: OperationContext, rule: HomeCardRule): Promise<boolean> {
  if (rule.permission && !ctx.can(rule.permission)) return false;
  return rule.visible ? await rule.visible(ctx) : true;
}

/**
 * The cards the viewer gets, in order, each with its data. A rule that throws fails the whole
 * query (Home then shows its error state with a retry), because the transaction cannot continue.
 */
export const homeCards = defineQuery('nav.homeCards', async (ctx): Promise<HomeCardsView> => {
  const rules = [...registered.values()]
    .map((rule, position) => ({ rule, position }))
    .sort((a, b) => (a.rule.order ?? Number.POSITIVE_INFINITY) - (b.rule.order ?? Number.POSITIVE_INFINITY) || a.position - b.position)
    .map(({ rule }) => rule);
  const cards: HomeCardView[] = [];
  for (const rule of rules) {
    if (await shows(ctx, rule)) cards.push({ id: rule.id, data: rule.data ? await rule.data(ctx) : null });
  }
  return { cards };
});
