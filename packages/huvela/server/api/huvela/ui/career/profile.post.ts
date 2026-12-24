import { saveProfile, saveProfileInput } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.career.self', input: saveProfileInput, operation: saveProfile });
