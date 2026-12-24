/**
 * Company Values: the Catalog kind `org.company_value`, edited on its Catalog page with the
 * Catalog's commands and Permissions, and the one question a module that cites a value asks before
 * it stores a new reference.
 *
 * A module that cites a value (a competency of group `values`, a Recognition) calls
 * `companyValueReference` when it records a new reference and stores what it returns: the code and
 * the label shown at that moment. A retired value is refused, so it blocks every new reference,
 * while a record that already cites it keeps its code and label; nothing is copied back when the
 * Organization renames a value later.
 */
import { type CatalogLabels, catalogKindDetail } from '../../../kernel/catalog';
import { HuvelaError } from '../../../kernel/errors';
import { defineQuery } from '../../../kernel/http';
import { LocalDate } from '../../../kernel/time';
import { companyValue, refuse, structureToday } from './kinds';

/** What a record stores when it cites a Company Value: the code and the label shown at the time. */
export interface CompanyValueReference {
  readonly code: string;
  /** The labels the Organization wrote, by data locale. */
  readonly labels: CatalogLabels;
  /** A system label (an i18n key), for an item a reference default added; `null` otherwise. */
  readonly labelKey: string | null;
}

/**
 * A Company Value a new reference may cite today (UTC: values belong to the Organization, not to a
 * Legal Entity), with what the referencing record stores. Refused with `not_found` for a code that
 * is no Company Value, and with `domain_rule_violated` for a retired value
 * (`company_value_retired`) or one that only starts later (`company_value_not_started`).
 */
export const companyValueReference = defineQuery('org.companyValueReference', async (ctx, input: { code: string }): Promise<CompanyValueReference> => {
  const on = structureToday(ctx);
  const code = input.code.trim();
  const detail = await catalogKindDetail(ctx, { kind: companyValue.key, on });
  const item = detail.items.find(entry => entry.code === code);
  if (!item) {
    throw new HuvelaError('not_found', {
      i18nKey: 'huvela.org.structure.errors.unknown_company_value',
      params: { code },
      message: `org: no Company Value ${code}`,
    });
  }
  if (item.activeFrom !== null && LocalDate.compare(on, item.activeFrom) < 0) {
    throw refuse('domain_rule_violated', 'company_value_not_started', ['companyValue'], { code, date: item.activeFrom });
  }
  if (!item.active) throw refuse('domain_rule_violated', 'company_value_retired', ['companyValue'], { code, date: item.activeUntil ?? on });
  return { code: item.code, labels: item.labels, labelKey: item.labelKey };
});
