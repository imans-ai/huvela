/**
 * The lists the `formalities` group's port and table share, so that the table does not import the
 * port file. Pure.
 */
export const FORMALITY_KINDS = ['document', 'acceptance', 'payment', 'filing', 'exam', 'decision', 'communication'] as const;
export type FormalityKind = (typeof FORMALITY_KINDS)[number];

/** Who acts on a Formality: a role, resolved to people through the agenda's Responsibility Matrix. */
export const FORMALITY_RESPONSIBLES = ['hr', 'payroll', 'obligations', 'occupational_health', 'worker', 'manager'] as const;
export type FormalityResponsible = (typeof FORMALITY_RESPONSIBLES)[number];

/** The dates a due rule counts from. */
export const DUE_ANCHORS = ['start', 'end', 'return', 'benefit_from', 'recorded'] as const;
export type DueAnchor = (typeof DUE_ANCHORS)[number];
