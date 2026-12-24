/**
 * The `br` Country Pack's implementation of the `people.separationClass` port: the class of a
 * termination's official motive (eSocial Tabela 19, dataset `people.termination-motives`), read on
 * the last day worked. The motive is the one the termination records, or the one the pack gives its
 * reason (`domain/separation.ts`); a motive the table does not hold on that day, or a reason the
 * pack gives no motive, answers `null`, and the Modality decides. Registered from the `people`
 * area's `spine` composition part. Not legal advice.
 */
import { implementPort, readDataset } from '../../../kernel/country/ports';
import { type SeparationClassPort, peopleSeparationClassPort } from '../../../areas/people/ports';
import { br } from '../pack';
import { brTerminationMotives } from './datasets/termination-motives';
import { MOTIVE_CLASSES, motiveOf } from './domain/separation';

const separation: SeparationClassPort = {
  classify(input) {
    const motive = motiveOf(input);
    if (motive === null) return null;
    const table = readDataset(brTerminationMotives, input.lastDay);
    if (table.status !== 'found') return null;
    const inForce = table.content.rows.some(row => row.code === motive && row.validFrom <= input.lastDay && (row.validTo === null || input.lastDay <= row.validTo));
    const separationClass = MOTIVE_CLASSES[motive];
    return inForce && separationClass ? { motive, separationClass } : null;
  },
};

export const brPeopleSeparationClass = implementPort(br, peopleSeparationClassPort, separation, {
  notes: ['huvela.pack.br.people.notes.separation_class'],
});
