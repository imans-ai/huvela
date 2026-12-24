/**
 * Reference defaults of operation group `configuration` of the `recruiting` area. Joined by the
 * area's `defaults.ts`.
 *
 * - The starter close reasons, named from the locale files until the Organization names them.
 * - The recruiting lead profile (`recruiting.lead`), which approves requisitions by default: the
 *   recruiter's capabilities plus authorising offers, configuring, exporting and insights.
 * - The shipped `recruiter` profile gains the recruiting capabilities and the `recruitment` and
 *   `candidate_pay` classes (version 1), and loses `huvela.people.view` and `huvela.people.manage`
 *   (version 2, ADR 0071): recruiters create candidates
 *   through the Person Source `recruiting.candidate` and reach them only through their Candidacies,
 *   so a recruiter's Grant over a plant reaches its candidates and none of its employees.
 * - The administrator profile gains what it needs to run recruiting (never confidential Openings).
 */
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { type DefaultItem, defineDefaults } from '../../../kernel/seeding';
import { STARTER_CLOSE_REASONS } from './domain/model';
import { closeReasons, writeCloseReason } from './close-reasons';
import { RECRUITING_CONFIGURE, RECRUITING_LEAD_PROFILE, RECRUITING_MANAGE, RECRUITING_VIEW, REQUISITIONS_MANAGE } from './kinds';

const RECRUITER = [
  RECRUITING_VIEW,
  RECRUITING_MANAGE,
  REQUISITIONS_MANAGE,
  'huvela.recruiting.offers_manage',
  'huvela.recruiting.talent_search',
] as const;

const LEAD = [
  ...RECRUITER,
  'huvela.recruiting.offers_authorize',
  RECRUITING_CONFIGURE,
  'huvela.recruiting.export',
  'huvela.recruiting.insights_view',
] as const;

const starterReasons: DefaultItem[] = STARTER_CLOSE_REASONS.map(reason => ({
  key: `configuration.close_reason.${reason.code}`,
  version: 1,
  async insert(ctx) {
    if ((await closeReasons(ctx)).some(row => row.code === reason.code)) return;
    await writeCloseReason(ctx, { ...reason, name: null, starter: true });
  },
}));

const profiles: DefaultItem[] = [
  defineReferenceProfile({
    key: RECRUITING_LEAD_PROFILE,
    labelKey: 'huvela.recruiting.configuration.profiles.lead',
    version: 1,
    capabilities: LEAD,
    dataClasses: ['directory', 'personal_identity', 'recruitment', 'candidate_pay'],
  }),
  extendReferenceProfile({ profile: 'recruiter', version: 2, capabilities: RECRUITER, dataClasses: ['recruitment', 'candidate_pay'], withdraw: ['huvela.people.view', 'huvela.people.manage'] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: [RECRUITING_VIEW, RECRUITING_MANAGE, REQUISITIONS_MANAGE, RECRUITING_CONFIGURE] }),
].map(item => ({ ...item, key: `configuration.${item.key}` }));

export const defaults = defineDefaults([...starterReasons, ...profiles]);
