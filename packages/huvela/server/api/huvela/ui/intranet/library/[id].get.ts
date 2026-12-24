import { libraryInputs, libraryItem } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.intranet.view', input: libraryInputs.byId, operation: libraryItem });
