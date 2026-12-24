/**
 * What hiring adds to the people area's checks:
 *
 * - `hiringConfirmationCheck`: a confirmation of a relationship that has an open Hiring Case is
 *   refused while a section the case asks is neither accepted nor on file (`sections_pending`),
 *   whoever confirms it and from whichever page; `formalize` passes through it like any other.
 * - `startPurpose`: the completeness purpose `start`, whose findings are the reasons a
 *   relationship is not Cleared to Start, each a warning (the start is a date: nothing is
 *   blocked).
 *
 * Both are registered by the composition file, in the people area's shapes.
 */
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { caseOfRelationship, sectionRowsOf, sectionsFor } from './cases';
import { clearanceFacts } from './clearance';
import { isOpen, sectionDone } from './domain/model';
import { refuse } from './kinds';

/** One finding of the `start` purpose, in the people area's completeness shape. */
export interface StartFinding {
  readonly relationshipId: string;
  readonly requirement: { readonly key: string; readonly labelKey: string; readonly documentType: null; readonly field: null };
  readonly status: 'missing';
  readonly severity: 'warn';
  readonly source: 'area';
  readonly blocks: string;
  readonly fix: { readonly kind: 'edit_record'; readonly labelKey: string };
}

export const hiringConfirmationCheck = {
  id: 'journeys.hiring_sections',
  async check(ctx: CommandContext, subject: { readonly relationshipId: Id }): Promise<void> {
    const row = await caseOfRelationship(ctx, subject.relationshipId);
    if (!row || !isOpen(row.state)) return;
    const rows = await sectionRowsOf(ctx, row.id);
    const pending = sectionsFor(row.kind).filter(section => !sectionDone(rows.find(item => item.sectionKey === section.key)?.state ?? 'needed'));
    if (pending.length > 0) throw refuse('domain_rule_violated', 'sections_pending', ['sections'], { count: pending.length });
  },
};

export const START_PURPOSE = 'start';

export const startPurpose = {
  id: START_PURPOSE,
  labelKey: 'huvela.journeys.hiring.clearance.purpose',
  async findings(ctx: OperationContext, input: { readonly relationshipIds: readonly Id[]; readonly date: LocalDate }): Promise<ReadonlyMap<Id, readonly StartFinding[]>> {
    const out = new Map<Id, readonly StartFinding[]>();
    for (const relationshipId of input.relationshipIds) {
      const facts = await clearanceFacts(ctx, { relationshipId, date: input.date });
      if (!facts) continue;
      out.set(relationshipId, facts.reasons.map(reason => ({
        relationshipId,
        requirement: { key: `start:${reason.code}`, labelKey: reason.labelKey, documentType: null, field: null },
        status: 'missing',
        severity: 'warn',
        source: 'area',
        blocks: START_PURPOSE,
        fix: { kind: 'edit_record', labelKey: 'huvela.journeys.hiring.clearance.fix' },
      })));
    }
    return out;
  },
};
