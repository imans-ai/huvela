/**
 * The `br` Country Pack's Statutory Dataset `people.movement-rules`: the parameters of the
 * Brazilian rules of Movements, chains and terms (`./movement-rules.ts`), versioned by the period
 * of the law they hold for, so that a reviewed Movement pins the version it was reviewed with.
 *
 * - Term limits: the CLT fixed term (two years, one extension; arts. 443, 445, 451), the trial (90
 *   days, one extension; art. 445 sole paragraph), the apprenticeship (two years, no extension;
 *   art. 428 § 3), the internship (two years; Lei 11.788/2008 art. 11) and temporary work (180
 *   days and one extension up to 270; Lei 6.019/1974 art. 10 §§ 1 and 2).
 * - Chains: a fixed term within six months of another (art. 452); a temporary worker back at the
 *   same client only after 90 days (Lei 6.019/1974 art. 10 § 5); a former employee placed back
 *   through a contractor only after 18 months (Lei 6.019/1974 art. 5-D).
 * - A position of trust 40% above the effective pay (art. 62, II and sole paragraph).
 * - S-2206 and S-2205 due by the 15th of the following month.
 *
 * Taken from the CLT, Lei 6.019/1974 and the eSocial S-1.3 layout. The first version
 * holds from the labour reform (Lei 13.467/2017, in force on 2017-11-11), which wrote art. 5-D; a
 * change of the law is a new version, never an edit of this one. Not legal advice.
 */
import { defineStatutoryDataset } from '../../../../kernel/country/ports';
import { br } from '../../pack';
import type { MovementRulesContent } from '../movement-rules';

const CONTENT: MovementRulesContent = {
  termLimits: [
    { subtype: 'fixed_term', maxMonths: 24, maxDays: null, initialMaxDays: null, maxExtensions: 1, source: 'CLT, arts. 443, 445 e 451' },
    { subtype: 'trial', maxMonths: null, maxDays: 90, initialMaxDays: null, maxExtensions: 1, source: 'CLT, art. 445, parágrafo único, e art. 451' },
    { subtype: 'apprenticeship', maxMonths: 24, maxDays: null, initialMaxDays: null, maxExtensions: 0, source: 'CLT, art. 428, § 3º' },
    { subtype: 'internship', maxMonths: 24, maxDays: null, initialMaxDays: null, maxExtensions: null, source: 'Lei 11.788/2008, art. 11' },
    { subtype: 'temporary', maxMonths: null, maxDays: 270, initialMaxDays: 180, maxExtensions: 1, source: 'Lei 6.019/1974, art. 10, §§ 1º e 2º' },
  ],
  successionSubtypes: ['fixed_term', 'trial', 'apprenticeship'],
  successionMonths: 6,
  temporaryReturnDays: 90,
  outsourcingQuarantineMonths: 18,
  trustDifferentialPercent: 40,
  filingDay: 15,
};

export const brMovementRules = defineStatutoryDataset<MovementRulesContent>(br, {
  key: 'people.movement-rules',
  labelKey: 'huvela.pack.br.people.rules.datasets.movement_rules',
  versions: [
    {
      version: '2026.1',
      validFrom: '2017-11-11',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'CLT (Decreto-Lei 5.452/1943), texto compilado, arts. 62, 428, 443, 445, 450, 451, 452, 468 e 469', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452compilado.htm' },
        { title: 'Lei 6.019/1974 (trabalho temporário e terceirização), arts. 5º-D e 10', url: 'https://www.planalto.gov.br/ccivil_03/leis/l6019.htm' },
        { title: 'Lei 11.788/2008 (estágio), art. 11', url: 'https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2008/lei/l11788.htm' },
        { title: 'eSocial, Manual de Orientação (MOS): prazos de S-2205 e S-2206', url: 'https://www.gov.br/esocial/pt-br/documentacao-tecnica/manuais' },
      ],
      hash: 'sha256:7110586e13dda2ed6babdc67945f6f24a73964a40a490c62128a8d99f7057128',
      content: CONTENT,
    },
  ],
});
