import { benefitLapseDecision, decideBenefitLapse } from '../../../../areas/benefits';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.benefits.manage', input: benefitLapseDecision, operation: decideBenefitLapse });
