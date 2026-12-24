/**
 * Ports the `recognition` area declares. Other modules' composition files and the Country Packs
 * import this file.
 *
 * - `recognition.celebrationNotes` (pack port): what the Processing Registry notes about the legal
 *   basis of each kind of Celebration in a country (in Brazil consent for the birthday and
 *   legitimate interest with an opt-out for the work anniversary). Core holds no country's
 *   reasoning; a country without an implementation shows no note.
 * - The Celebration directory (`registerCelebrationDirectory`): which of some Persons the viewer's
 *   Directory lists today and the birthday each published there, served from the composition root
 *   by the people area's Directory, so a Celebration never reaches wider than the Directory, never
 *   names someone under a Visibility Restriction and reads the Directory's opt-in instead of a
 *   birth date. With none registered, nobody is listed and there are no Celebrations.
 */
import { definePort } from '../../kernel/country';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import type { LegalBasis } from '../../kernel/privacy';

/** The registry note of one kind of Celebration in a country. */
export interface CelebrationBasisNote {
  readonly basis: LegalBasis;
  /** Copy key of the note. */
  readonly noteKey: string;
}

export interface CelebrationNotesPort {
  notes(): { readonly birthday: CelebrationBasisNote; readonly workAnniversary: CelebrationBasisNote };
}

export const celebrationNotesPort = definePort<CelebrationNotesPort>({
  name: 'recognition.celebrationNotes',
  statutory: false,
  labelKey: 'huvela.recognition.ports.celebration_notes',
});

/** A person as the viewer's Directory lists them today. */
export interface ListedColleague {
  /** The day and month they published; `null`: not published. */
  readonly birthday: { readonly month: number; readonly day: number } | null;
}

export interface CelebrationDirectory {
  /** Those of `personIds` the viewer's Directory lists today; a Person not listed is left out. */
  listed(ctx: OperationContext, input: { readonly personIds: readonly Id[] }): Promise<ReadonlyMap<Id, ListedColleague>>;
}

let directory: CelebrationDirectory | null = null;

/**
 * Registers the Celebration directory, from the composition root. A later registration replaces
 * the earlier one (a test's fake); the returned function puts the earlier one back.
 */
export function registerCelebrationDirectory(port: CelebrationDirectory): () => void {
  const previous = directory;
  directory = port;
  return () => {
    directory = previous;
  };
}

/** The registered directory, or `null`. */
export const celebrationDirectory = (): CelebrationDirectory | null => directory;
