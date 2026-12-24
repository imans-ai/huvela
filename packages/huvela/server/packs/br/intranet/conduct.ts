/**
 * The Brazil Country Pack's implementation of the `intranet.conduct` port (ADR 0142 as amended, ADR
 * 0145).
 *
 * - The opened detail of the Follow-up List is allowed: there is no statute against it, and the
 *   Organization's switch decides (on by default). Its legal basis is
 *   legitimate interest with a written balancing test (LGPD art. 7 IX and art. 10), to be
 *   validated.
 * - Confirmation-required announcements ask people to read and confirm during their working hours:
 *   time at the employer's disposal counts as working time (CLT art. 4) and required availability
 *   outside it is on-call time (TST Súmula 428).
 *
 * Not legal advice.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type ConductPort, conductPort } from '../../../areas/intranet/ports';
import { br } from '../pack';

const conduct: ConductPort = {
  policy: () => ({
    followUpDetail: 'allowed',
    workingTimeLine: true,
    sensitiveTextTerms: ['diagnóstico', 'depressão', 'quimioterapia', 'HIV'],
    source: 'LGPD arts. 7 IX and 10; CLT art. 4; TST Súmula 428',
  }),
};

/** The intranet's conduct rules in Brazil: the opened detail allowed, the working-time line shown. */
export const brConduct = implementPort(br, conductPort, conduct, {
  notes: ['huvela.intranet.announcements.ports.br_conduct'],
});
