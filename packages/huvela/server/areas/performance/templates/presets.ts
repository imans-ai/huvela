/**
 * The Review Programme presets the Organization's Country Packs offer (port
 * `performance.programmePresets`): for every pack serving one of its Legal Entities, its presets
 * with the Legal Entities it serves. A pack without an implementation offers none. Internal to the
 * area: `programmes.ts` lists them and makes programmes from them, the `cycles` group checks a
 * preset's guard at enrolment.
 */
import { portFor } from '../../../kernel/country';
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { listLegalEntities } from '../../../kernel/structure';
import { today } from '../../../kernel/time';
import { type ProgrammePreset, programmePresetsPort } from './ports';

export interface OfferedPreset extends ProgrammePreset {
  /** The Legal Entities whose pack offers it. */
  readonly legalEntityIds: readonly Id[];
}

/** Every preset offered to the Organization, by code; the same code from two packs is offered once per pack's entities. */
export async function offeredPresets(ctx: OperationContext): Promise<OfferedPreset[]> {
  const byCode = new Map<string, OfferedPreset>();
  for (const entity of await listLegalEntities(ctx, {})) {
    let presets: readonly ProgrammePreset[];
    try {
      presets = portFor({ country: entity.country }, programmePresetsPort, today(ctx.clock, entity.timeZone)).presets();
    }
    catch (error) {
      if (HuvelaError.is(error, 'unsupported')) continue;
      throw error;
    }
    for (const preset of presets) {
      const known = byCode.get(preset.code);
      byCode.set(preset.code, { ...(known ?? preset), legalEntityIds: [...(known?.legalEntityIds ?? []), entity.id] });
    }
  }
  return [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code));
}

/** The preset of a code, or `null` when no pack of the Organization offers it. */
export async function offeredPreset(ctx: OperationContext, code: string): Promise<OfferedPreset | null> {
  return (await offeredPresets(ctx)).find(preset => preset.code === code) ?? null;
}
