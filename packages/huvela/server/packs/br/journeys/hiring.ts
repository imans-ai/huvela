import { type HiringPort, type KitItemDefinition, hiringPort } from '../../../areas/journeys/ports';
import { implementPort } from '../../../kernel/country/ports';
import { br } from '../pack';

const copy = 'huvela.pack.br.journeys';

const telework: KitItemDefinition = {
  key: 'journeys.telework_term', owner: 'journeys', labelKey: `${copy}.items.telework_term`, journeyKind: 'onboarding', documentType: 'contract_amendment',
};
const apprentice: KitItemDefinition = {
  key: 'journeys.employment_contract', owner: 'journeys', labelKey: `${copy}.items.apprentice_contract`, journeyKind: 'onboarding', documentType: 'employment_contract',
  externalSigners: ['training_entity'],
};

export const brHiring = implementPort<HiringPort>(br, hiringPort, {
  kitFor({ kind, facts }) {
    if (kind === 'contractor') return [{ key: 'journeys.service_contract', owner: 'journeys', labelKey: `${copy}.items.service_contract`, journeyKind: 'onboarding', documentType: 'service_contract' }];
    if (kind !== 'employee') return [];
    const items = facts?.workerCategory === '103' ? [apprentice] : [];
    if (facts?.arrangement === 'remote' || facts?.arrangement === 'hybrid') items.push(telework);
    return items;
  },
}, { level: 'partial', notes: [`${copy}.coverage`] });
