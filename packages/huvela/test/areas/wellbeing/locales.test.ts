import { expect, it } from 'vitest';
import en from '../../../i18n/locales/en/wellbeing.json';
import es from '../../../i18n/locales/es/wellbeing.json';
import pt from '../../../i18n/locales/pt-br/wellbeing.json';

function keys(value: object, prefix = ''): string[] {
  return Object.entries(value).flatMap(([key, leaf]) => typeof leaf === 'string' ? [`${prefix}${key}`] : keys(leaf, `${prefix}${key}.`)).sort();
}

it('ships the same wellbeing copy keys in all three locales', () => {
  expect(keys(es)).toEqual(keys(en));
  expect(keys(pt)).toEqual(keys(en));
});
