import { archiveSpace, spacesInputs } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.intranet.view', input: spacesInputs.spaceQuery, operation: archiveSpace });
