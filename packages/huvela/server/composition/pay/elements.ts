/**
 * Composition registration of operation group `elements` of the `pay` area: the Brazil pack's
 * `pay.elements` and the Statutory Datasets it checks classifications against (the natures of
 * Tabela 03 and the three incidence code lists), the group's subject kinds and the Request Type
 * `pay.classification`. Run at boot by `server/composition/pay.ts`, in the group order.
 */
import { registerRequestType } from '../../kernel/approvals';
import { registerDataset, registerPortImplementation } from '../../kernel/country';
import { classificationRequestType, processorRubricSheet, registerPayElements } from '../../areas/pay';
import { registerSheet } from '../../kernel/import';
import { brPayDatasets, brPayElements } from '../../packs/br/pay';

export function register(): void {
  registerPortImplementation(brPayElements);
  registerDataset(...brPayDatasets);
  registerPayElements();
  registerRequestType(classificationRequestType);
  registerSheet(processorRubricSheet);
}
