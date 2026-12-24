import { commentInputs, tagComment } from '../../../../../../../areas/climate';
import { defineHuvelaRoute } from '../../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.climate_comments.review', input: commentInputs.tag, operation: tagComment });
