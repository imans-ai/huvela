import { z } from 'zod';
import { endAppointment } from '../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({
  permission: 'huvela.intranet.boards_manage', operation: endAppointment,
  input: z.object({ id: Id.schema, endsOn: LocalDate.schema }),
});
