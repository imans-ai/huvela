import { MANAGE_LIBRARY, libraryInputs, moveLibraryItem } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: MANAGE_LIBRARY, input: libraryInputs.move, operation: moveLibraryItem });
