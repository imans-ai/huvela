import { defineHuvelaRoute } from '../../../../kernel/http';
import { observationsInputs, saveTagMapping } from '../../../../areas/competencies';

/** POST /api/huvela/ui/competencies/tag-mappings — maps a recruiting tag to a competency, or removes the mapping. */
export default defineHuvelaRoute({
  permission: 'huvela.competencies.manage',
  input: observationsInputs.tagMappingInput,
  operation: saveTagMapping,
});
