/**
 * The `access` kernel module's reference defaults: the eight default Access Profiles,
 * inserted once into every Organization (insert only; a customer's later version is never touched).
 * A later change of a default profile is a new item version that adds a profile version.
 */
import { defineDefaults } from '../seeding';
import { DEFAULT_PROFILES } from './domain/profiles';
import { insertDefaultProfile } from './profiles';

export const defaults = defineDefaults(DEFAULT_PROFILES.map(profile => ({
  key: `profile.${profile.key}`,
  version: 1,
  insert: ctx => insertDefaultProfile(ctx, profile),
})));
