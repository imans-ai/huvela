import { invite, spacesInputs } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { Id } from '../../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.intranet.view', input: spacesInputs.spaceQuery.extend({ personId: Id.schema }), operation: invite });
