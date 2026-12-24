/**
 * How a frame collects contributions: one registry per frame, filled by `register` calls that run
 * when a client entry is evaluated (every entry is evaluated at boot, `app/plugins`). Pure: no
 * Nuxt, no Vue runtime.
 */

/** What every contribution to a frame carries. */
export interface FrameContribution {
  /** `<group>.<name>` (`relationships-core.employment`), unique in its frame. */
  readonly id: string;
  /** The copy key of its label, in the contributing group's own locale file. */
  readonly labelKey: string;
  /** Position in the frame; gaps of ten. Contributions without one follow, in registration order. */
  readonly order?: number;
}

export interface FrameRegistry<T extends FrameContribution> {
  /**
   * Adds a contribution. Registering an id again replaces the earlier one in place (a hot reload
   * evaluates the contributing file again).
   */
  register(contribution: T): void;
  /** The contributions, ordered. */
  list(): readonly T[];
}

const CONTRIBUTION_ID = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9_-]*)+$/;

export function createFrameRegistry<T extends FrameContribution>(frame: string): FrameRegistry<T> {
  const contributions = new Map<string, T>();
  return {
    register(contribution) {
      if (!CONTRIBUTION_ID.test(contribution.id)) {
        throw new Error(`${frame}: contribution id ${contribution.id} must be <group>.<name>, such as relationships-core.employment`);
      }
      contributions.set(contribution.id, Object.freeze({ ...contribution }));
    },
    list() {
      const position = [...contributions.keys()];
      return [...contributions.values()].sort((a, b) =>
        (a.order ?? Number.POSITIVE_INFINITY) - (b.order ?? Number.POSITIVE_INFINITY) || position.indexOf(a.id) - position.indexOf(b.id));
    },
  };
}
