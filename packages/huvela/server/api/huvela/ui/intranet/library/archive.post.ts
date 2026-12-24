import { MANAGE_LIBRARY, archiveLibraryItem, libraryInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: MANAGE_LIBRARY, input: libraryInputs.byId, operation: archiveLibraryItem });
