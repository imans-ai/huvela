import { libraryInputs, publishLibraryVersion } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.intranet.view', input: libraryInputs.publish, operation: publishLibraryVersion });
