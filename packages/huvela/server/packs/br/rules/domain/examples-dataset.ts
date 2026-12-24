/**
 * The `br` Statutory Dataset `rules.examples`: the legal values and limits of the two example Rule
 * Parameters (overtime premium, hour-bank compensation window), as pure data. `../index.ts` declares
 * it with its hash; golden cases cite its version.
 *
 * Source: CLT, arts. 59, 611-A, 611-B and 620. Not legal advice; the table of negotiable parameters
 * awaits specialist validation.
 */

/** The content of one version. A `type`, so that it is a JSON value. */
export type BrRulesExamples = {
  readonly overtimePremium: {
    /** The least premium any source may set: 50% (CF art. 7º, XVI; CLT art. 59, §1º). */
    readonly minimum: string;
    readonly reference: string;
  };
  readonly hourBankWindow: {
    /** Without any agreement there is no hour bank: extra hours are paid as overtime. */
    readonly withoutAgreement: number;
    /** Compensation inside the same month, by tacit or written individual agreement (CLT art. 59, §6º). */
    readonly sameMonth: number;
    /** By written individual agreement, compensated within six months (CLT art. 59, §5º). */
    readonly individualWrittenMaximum: number;
    /** By collective agreement, compensated within one year (CLT art. 59, §2º; art. 611-A, II). */
    readonly collectiveMaximum: number;
    readonly reference: string;
  };
};

export const BR_RULES_EXAMPLES_KEY = 'rules.examples';

/** Version `2017.1`: the rules in force since Lei 13.467/2017 took effect on 2017-11-11. */
export const BR_RULES_EXAMPLES_2017: BrRulesExamples = {
  overtimePremium: {
    minimum: '0.5',
    reference: 'CF art. 7º, XVI; CLT art. 59, §1º; CLT art. 611-B',
  },
  hourBankWindow: {
    withoutAgreement: 0,
    sameMonth: 1,
    individualWrittenMaximum: 6,
    collectiveMaximum: 12,
    reference: 'CLT art. 59, §§2º, 5º e 6º; CLT art. 611-A, II',
  },
};

export const BR_RULES_EXAMPLES_SOURCES = [
  { title: 'Constituição Federal, art. 7º, XVI', url: 'https://www.planalto.gov.br/ccivil_03/constituicao/constituicao.htm' },
  { title: 'CLT (Decreto-Lei nº 5.452/1943), arts. 59, 611-A, 611-B e 620', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452compilado.htm' },
  { title: 'Lei nº 13.467/2017', url: 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2017/lei/l13467.htm' },
] as const;
