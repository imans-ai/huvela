import { closeModerationAccess, spacesInputs } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.intranet.moderation_access', input: spacesInputs.spaceQuery, operation: closeModerationAccess });
