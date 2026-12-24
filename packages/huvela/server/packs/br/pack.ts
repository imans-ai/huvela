import { defineCountryPack } from '../../kernel/country/ports';

/**
 * The `br` Country Pack (Brazil). `release` is written into every pin of a calculation that used
 * this pack's rules or datasets; raise it with every change to them (ADR 0005).
 */
export const br = defineCountryPack({
  code: 'br',
  countries: ['BR'],
  release: '2026.12.1',
  labelKey: 'huvela.pack.br.name',
});
