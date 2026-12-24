/**
 * The `br` Country Pack's Review Programme presets: the
 * "Early-tenure review" (pt: avaliação de início de vínculo), over the core `trial_term_end`
 * anchor: a review due ten days before each trial term ends, written by the manager alone. A trial
 * contract (contrato de experiência) lasts at most 90 days with one extension (CLT arts. 443 §2º,
 * 445 and 451), so the review opens 24 days
 * before the end, the manager's form is due 12 days before it, and the Conclusion and the release
 * close 10 days before it, when the `journeys` area opens its Trial Review.
 *
 * The preset is off by default: HR makes a programme from it, which starts as a draft. It decides
 * nothing: the trial's outcome is the Trial Review's, and a released early-tenure review is only
 * evidence a manager may cite there. Not legal advice.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type ProgrammePresetsPort, programmePresetsPort } from '../../../areas/performance/ports';
import { br } from '../pack';

export const EARLY_TENURE_PRESET = 'early_tenure';

const presets: ProgrammePresetsPort = {
  presets: () => [
    {
      code: EARLY_TENURE_PRESET,
      labelKey: 'huvela.performance.pack_br.presets.early_tenure.name',
      descriptionKey: 'huvela.performance.pack_br.presets.early_tenure.description',
      anchor: { kind: 'trial_term_end', parameters: {} },
      offsets: { opens: -24, answeringDue: -12, answeringCutoff: -10, conclusionDue: -10, releaseFrom: -12, releaseUntil: -10 },
      managerOnly: true,
    },
  ],
};

/** The Review Programme presets of Brazil. */
export const brProgrammePresets = implementPort(br, programmePresetsPort, presets);
