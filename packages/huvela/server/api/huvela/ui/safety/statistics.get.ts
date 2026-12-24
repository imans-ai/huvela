import { z } from 'zod';
import { staffStatistics } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({ permission: 'huvela.safety.statistics_view', input: z.object({ establishmentId: Id.schema, month: LocalDate.schema }),
  operation: staffStatistics,
});
