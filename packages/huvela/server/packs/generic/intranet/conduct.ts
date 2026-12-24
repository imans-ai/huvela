/**
 * The `generic` Country Pack's implementation of the `intranet.conduct` port: the opened detail of
 * the Follow-up List is allowed and the Organization's switch decides; no working-time line. A
 * Portugal pack, when it exists, ships the detail forced off until a specialist confirms what
 * information to workers' representatives and what impact assessment it needs (Lei 58/2019 art. 28;
 * Código do Trabalho arts. 20 and 21).
 */
import { implementPort } from '../../../kernel/country/ports';
import { type ConductPort, conductPort } from '../../../areas/intranet/ports';
import { generic } from '../pack';

const conduct: ConductPort = {
  policy: () => ({
    followUpDetail: 'allowed',
    workingTimeLine: false,
    sensitiveTextTerms: ['diagnosis', 'diagnóstico', 'depression', 'depresión', 'chemotherapy', 'quimioterapia', 'HIV', 'VIH'],
    source: 'International core',
  }),
};

/** The intranet's conduct rules without a country pack: the opened detail allowed, no working-time line. */
export const genericConduct = implementPort(generic, conductPort, conduct, {
  notes: ['huvela.intranet.announcements.ports.generic_conduct'],
});
