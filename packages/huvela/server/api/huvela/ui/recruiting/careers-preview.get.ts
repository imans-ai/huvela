import { careersPreview, openingsInputs } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.recruiting.view', input: openingsInputs.nothing, operation: careersPreview });
