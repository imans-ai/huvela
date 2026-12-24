import { poolReview, talentInputs } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.recruiting.talent_search', input: talentInputs.review, operation: poolReview });
