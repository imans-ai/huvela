import { certificateSettingsInput, setCertificateReviewMode } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.occupational_health.configure', input: certificateSettingsInput, operation: setCertificateReviewMode });
