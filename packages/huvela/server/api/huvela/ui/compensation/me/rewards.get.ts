import { z } from 'zod';
import { TOTAL_REWARD_PERMISSION, myTotalReward } from '../../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({
  permission: TOTAL_REWARD_PERMISSION,
  input: z.object({}).strict(),
  operation: myTotalReward,
});
