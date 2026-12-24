import { MANAGE_LIBRARY, libraryInputs, saveFolder } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: MANAGE_LIBRARY, input: libraryInputs.folder, operation: saveFolder });
