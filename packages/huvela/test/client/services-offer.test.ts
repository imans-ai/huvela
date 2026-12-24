import { describe, expect, it } from 'vitest';
import { categoryIcon, serviceName, stateColor, textOf } from '../../app/areas/services/offer/labels';
import { MY_REQUEST_STATES, SERVICE_CATEGORIES } from '../../app/areas/services/offer/types';

const t = (key: string, params?: Record<string, unknown>) => (params ? `${key}(${JSON.stringify(params)})` : key);

describe('the catalogue’s words', () => {
  it('uses HR’s label in the reader’s locale, otherwise the owner’s copy', () => {
    const service = { labelKey: 'huvela.x.label', labels: { 'pt-br': 'Pedir férias' } };
    expect(serviceName(service, 'pt-br', t)).toBe('Pedir férias');
    expect(serviceName(service, 'en', t)).toBe('huvela.x.label');
    expect(serviceName({ labelKey: 'huvela.x.label', labels: { en: '  ' } }, 'en', t)).toBe('huvela.x.label');
  });

  it('translates a keyed title with its parameters and keeps a record’s own text', () => {
    expect(textOf('Pedido a1', t)).toBe('Pedido a1');
    expect(textOf({ key: 'huvela.c', params: { reference: '1' } }, t)).toBe('huvela.c({"reference":"1"})');
  });

  it('has an icon for every category and a colour beside every state', () => {
    for (const category of SERVICE_CATEGORIES) expect(categoryIcon(category)).toMatch(/^i-lucide-/);
    for (const state of MY_REQUEST_STATES) expect(stateColor(state)).toBeTruthy();
  });
});
