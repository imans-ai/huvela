import { jobCatalogue, jobCatalogueInput } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: jobCatalogueInput, operation: jobCatalogue });
