/**
 * What the candidacies, talent and messages groups register at boot, from the candidacies group's
 * composition file (ADR 0071, ADR 0174):
 *
 * - the subject kinds of a Candidacy, a note, a Talent Profile, a Message Template and a Message;
 * - `huvela.recruiting.view` reached by Grants only, travelling through the Candidacies' reach rows;
 * - the hiring team over Candidacies as the Involvement Rule `recruiting.candidacy_team`, each role
 *   with its classes: recruiters contacts and pay, hiring managers pay, interviewers neither;
 * - the Catalog of skill tags, the due work that ends a Candidacy's operational window and the
 *   daily digest of the service clocks (one per owner);
 * - the subject authorizer of a Talent Profile's Documents (its CV): whoever sees the CV of one of
 *   the Person's Candidacies.
 *
 * The people area's registries (the Person Source, the reach source, the `candidate` role, the
 * merge, the Person Record tab) are wired in the composition file itself.
 */
import { and, eq } from 'drizzle-orm';
import { type InvolvementRule, registerCapability } from '../../../kernel/access';
import { registerCatalogKind } from '../../../kernel/catalog';
import { type SubjectAuthorizer, registerSubjectAuthorizer } from '../../../kernel/documents';
import type { OperationContext } from '../../../kernel/http';
import { type Id, subjectKinds } from '../../../kernel/ids';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { PARTICIPATE, RECRUITING_VIEW } from '../configuration/kinds';
import { messageKind, messageTemplateKind } from '../messages/kinds';
import { tagCatalog, talentProfileKind } from '../talent/kinds';
import { recruitingTalentProfile } from '../talent/schema';
import { candidacyTeamMembers, reachedCandidacies } from './access';
import { onSelectionWindowEnd } from './candidacies';
import { runDigest } from './digest';
import {
  CANDIDACY_REACH, CANDIDACY_TEAM_RULE, bulkOperationKind, candidacyKind, candidacyNoteKind, dailyDigestWork, digestKind, selectionWindowEndWork,
} from './kinds';
import { recruitingCandidacy } from './schema';
import { sightsOf } from './sight';

/** May the reader open the CV of this Talent Profile: one of the Person's Candidacies shows them the CV. */
const cvAuthorizer: SubjectAuthorizer = async (ctx: OperationContext, input: { subjectId: Id }) => {
  const [profile] = await ctx.tx.select({ personId: recruitingTalentProfile.personId }).from(recruitingTalentProfile)
    .where(and(eq(recruitingTalentProfile.organizationId, ctx.organization.id), eq(recruitingTalentProfile.id, input.subjectId)));
  if (!profile) return 'denied';
  const reached = await reachedCandidacies(ctx, eq(recruitingCandidacy.personId, profile.personId));
  const sights = await sightsOf(ctx, reached);
  return [...sights.values()].some(sight => sight.cv) ? 'allowed' : 'denied';
};

export const candidacyTeamRule: InvolvementRule = {
  id: CANDIDACY_TEAM_RULE,
  subjectKind: candidacyKind,
  roles: {
    recruiter: ['directory', 'recruitment', 'personal_identity', 'candidate_pay'],
    hiring_manager: ['directory', 'recruitment', 'candidate_pay'],
    interviewer: ['directory', 'recruitment'],
  },
  capabilities: [PARTICIPATE],
  members: candidacyTeamMembers,
};

export function registerCandidacies(): void {
  for (const kind of [candidacyKind, candidacyNoteKind, talentProfileKind, messageTemplateKind, messageKind, bulkOperationKind, digestKind]) subjectKinds.register(kind, 'recruiting');
  registerCapability(RECRUITING_VIEW, { owner: 'recruiting', self: 'none', manager: 'none', travelsVia: [CANDIDACY_REACH] });
  registerCatalogKind(tagCatalog);
  registerWorkHandler(selectionWindowEndWork, async (ctx, work) => onSelectionWindowEnd(ctx, work.payload.candidacyId));
  registerWorkHandler(dailyDigestWork, async (ctx, work) => runDigest(ctx, work.payload));
  registerSubjectAuthorizer(talentProfileKind, cvAuthorizer);
}
