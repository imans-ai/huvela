/**
 * What the `competencies` area registers at boot, called from its composition file: the subject
 * kinds of its records, the Catalog Kind of groups, and the reach of the derived access rules over
 * assessed levels and Observations (a person reads their own, a manager their reporting line's; HR
 * through a Grant). The `observations` group registers its own part (`observations/registration.ts`).
 * The Person Record tab rule is registered by the composition file with the `people` area's
 * registry.
 */
import { registerCapability } from '../../kernel/access';
import { registerCatalogKind } from '../../kernel/catalog';
import type { OperationContext } from '../../kernel/http';
import { subjectKinds } from '../../kernel/ids';
import { STANDING_CAPABILITY } from './assessments';
import { competencyAssessmentKind, competencyGroup, competencyKind, competencyProfileKind, proficiencyScaleKind } from './kinds';

/** The id of the Person Record tab, shared with the client contribution. */
export const COMPETENCIES_TAB = 'competencies.standing';

/**
 * The rule that lists the tab on a Person Record: the viewer holds the library's Permission and
 * either is the Person or reads `employment` about them (the expected levels follow the Job). Its
 * shape is the `people` area's `RecordTabRule`.
 */
export const competenciesTab = {
  id: COMPETENCIES_TAB,
  visible: (_ctx: OperationContext, viewer: { readonly classes: readonly string[]; readonly self: boolean; can(permission: string): boolean }): boolean =>
    viewer.can(STANDING_CAPABILITY) && (viewer.self || viewer.classes.includes('employment')),
};

export function registerCompetencies(): void {
  for (const kind of [competencyKind, proficiencyScaleKind, competencyProfileKind, competencyAssessmentKind]) subjectKinds.register(kind, 'competencies');
  registerCatalogKind(competencyGroup);
  // Assessed levels (`performance`) and Observations (`development`) are released to the person and
  // to their reporting line (ADR 0174). The self rule also writes, for the person's own
  // declarations, Reference Person labels and responses: the commands that use it ask for the self
  // rule only.
  registerCapability(STANDING_CAPABILITY, {
    owner: 'competencies',
    self: 'write',
    manager: 'read',
    release: { self: ['performance', 'development'], manager: ['performance', 'development'] },
  });
}
