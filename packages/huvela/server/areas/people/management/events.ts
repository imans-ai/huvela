/**
 * The group's event: a head, acting or reporting change that alters `managerOf`, published when it
 * is recorded, with the first effective date it alters and the references concerned (`{
 * effectiveDate, relationshipIds?, unitIds? }`). The approvals module declared the type it
 * re-resolves open steps from (`server/kernel/approvals/reactions.ts`); the group publishes that
 * one declaration, so there is a single schema. Data holds references and dates only.
 */
export { managementChanged } from '../../../kernel/approvals';
