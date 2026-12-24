/**
 * Which Movement reasons a later collective readjustment may offset at the data-base
 * (`compensable_at_data_base`; ADR 0170). Pure; read by `pay`'s Collective Adjustment through the
 * `people.relationship` port.
 *
 * No statute fixes the rule: each Collective Agreement's clause decides whether increases granted
 * since the previous data-base are absorbed. The
 * reading here follows the exclusions clauses usually write: increases from a promotion, merit, a
 * transfer or a lateral move, the end of an apprenticeship or an equalisation are kept; spontaneous
 * increases (an adjustment, a retention raise) and an advance on the readjustment are offset. An
 * `equity` increase corrects an inequality and is kept, the reading that favours the worker.
 * Reasons that never raise pay (a demotion) are not listed.
 */
// needs-validation: br.people.compensable-increases
export const COMPENSABLE_AT_DATA_BASE = ['adjustment', 'collective_adjustment', 'retention'] as const;
