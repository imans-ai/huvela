/**
 * The resolution a Journey keeps ("selection is a snapshot at start"): which template version was
 * chosen and why, the Phases and items it resolved to and why each item is included, left out or
 * unresolved, and the pack it was resolved with. Stored on the Journey and returned by `resolve`,
 * so the preview and the start show the same thing.
 */
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { JourneyKind, Phase } from './domain/model';
import type { ItemExplanation, ResolvedItem, TemplateExplanation } from './resolve';

export interface ChosenTemplate {
  readonly templateId: Id;
  readonly versionId: Id;
  readonly number: number;
  readonly name: string;
}

export interface JourneySnapshot {
  readonly kind: JourneyKind;
  /** The date the facts and conditions were read on. */
  readonly on: LocalDate;
  readonly template: ChosenTemplate | null;
  /** No template of the kind matched: the Pack Block alone (the `needs_template` finding). */
  readonly needsTemplate: boolean;
  readonly pack: { readonly code: string; readonly release: string };
  readonly phases: readonly Phase[];
  readonly items: readonly ResolvedItem[];
  readonly explanations: {
    readonly templates: readonly TemplateExplanation[];
    readonly items: readonly ItemExplanation[];
  };
}
