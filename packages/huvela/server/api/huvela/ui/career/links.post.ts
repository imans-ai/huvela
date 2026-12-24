import { saveCareerLink, saveCareerLinkInput } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.career.manage', input: saveCareerLinkInput, operation: saveCareerLink });
