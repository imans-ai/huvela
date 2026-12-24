/**
 * Reference Access Profiles shipped by other modules. An area never edits this
 * module's default list (`domain/profiles.ts`): it declares its profiles in its own seeded
 * `defaults.ts`, beside its other reference defaults, with the two items below, and the
 * composition root's defaults runner inserts them into every Organization after this module's own.
 *
 * - `defineReferenceProfile` ships a new profile (a leave administrator, a time administrator, a
 *   Custodian). Its key is `<module folder>.<snake_case>` (`time-off.leave_administrator`), its
 *   name an i18n key of the area's locale files.
 * - `extendReferenceProfile` adds the area's capabilities (classes, Aggregate Entitlements) to a profile of a module
 *   earlier in boot order, `access`'s eight defaults among them (`employee` gains
 *   `huvela.time_off.request`).
 *
 * A new profile may declare Designated Reviewer constraints, every Grant of it taking them: the
 * medical certificate reviewer of time off ships with `DESIGNATED_REVIEWER`.
 *
 * Both are versioned like every reference default: version 1 creates or extends; a later change
 * lists everything the item has added so far and raises `version`, and inserting it adds what the
 * profile's current version lacks as a new profile version. A version never removes a class, nor
 * a capability unless its item names it in `withdraw` (a changed default of A9: the `recruiter`
 * profile loses `huvela.people.view` and `huvela.people.manage`, ADR 0071); a customer's own versions
 * of the profile are built on, never replaced.
 */
import type { DataClass } from '../../db/schema/columns';
import type { DefaultItem } from '../seeding';
import { type ProfileConstraints, constraintsProblem } from './domain/constraints';
import { extendDefaultProfile, insertDefaultProfile } from './profiles';

/** What a module adds to a profile, or a new profile holds. */
export interface ProfileContent {
  readonly capabilities: readonly string[];
  readonly dataClasses: readonly DataClass[];
  /** Capabilities its Grants give only as aggregates over their population, never as rows (ADR 0161). */
  readonly aggregateEntitlements?: readonly string[];
}

const MODULE_KEY = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;
const PROFILE_KEY = /^(?:[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.)?[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/;

function checkVersion(key: string, version: number): void {
  if (!Number.isSafeInteger(version) || version < 1) throw new TypeError(`The version of reference profile ${key} is a whole number from 1`);
}

/** A new reference Access Profile of the declaring module, as an item of its `defineDefaults`. */
export function defineReferenceProfile(profile: ProfileContent & { key: string; labelKey: string; version: number; constraints?: ProfileConstraints | null }): DefaultItem {
  if (!MODULE_KEY.test(profile.key)) throw new TypeError(`A reference profile of an area is keyed <module folder>.<snake_case>, not "${profile.key}"`);
  checkVersion(profile.key, profile.version);
  if (constraintsProblem(profile.constraints)) throw new TypeError(`The maximum duration of reference profile ${profile.key} is a whole number of months from 1 to 12`);
  return {
    key: `profile.${profile.key}`,
    version: profile.version,
    insert: async (ctx) => {
      const content = {
        capabilities: profile.capabilities,
        dataClasses: profile.dataClasses,
        aggregateEntitlements: profile.aggregateEntitlements ?? [],
        constraints: profile.constraints ?? null,
      };
      await insertDefaultProfile(ctx, { key: profile.key, labelKey: profile.labelKey, ...content });
      await extendDefaultProfile(ctx, profile.key, content);
    },
  };
}

/**
 * Capabilities and classes the declaring module adds to an existing reference profile (`employee`,
 * `manager`, another module's profile earlier in boot order), as an item of its `defineDefaults`.
 */
export function extendReferenceProfile(extension: {
  profile: string;
  version: number;
  capabilities: readonly string[];
  dataClasses?: readonly DataClass[];
  aggregateEntitlements?: readonly string[];
  /** Capabilities a changed default takes away from the profile, as its next version. */
  withdraw?: readonly string[];
}): DefaultItem {
  if (!PROFILE_KEY.test(extension.profile)) throw new TypeError(`"${extension.profile}" is not a reference profile key`);
  checkVersion(extension.profile, extension.version);
  return {
    key: `profile.${extension.profile}`,
    version: extension.version,
    insert: async (ctx) => {
      const found = await extendDefaultProfile(ctx, extension.profile, {
        capabilities: extension.capabilities,
        dataClasses: extension.dataClasses ?? [],
        aggregateEntitlements: extension.aggregateEntitlements ?? [],
        withdraw: extension.withdraw ?? [],
      });
      if (!found) throw new TypeError(`Reference profile ${extension.profile} does not exist: extend only a profile of a module earlier in boot order`);
    },
  };
}
