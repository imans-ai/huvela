import { defineHuvelaRoute } from '../../../../kernel/http';
import { observationsInputs, tagMappings } from '../../../../areas/competencies';

/** GET /api/huvela/ui/competencies/tag-mappings — the recruiting tags mapped to competencies for the hiring hand-over. */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.manage',
  input: observationsInputs.nothing,
  operation: tagMappings,
});
