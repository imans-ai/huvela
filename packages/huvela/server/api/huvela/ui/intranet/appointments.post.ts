import { z } from 'zod';
import { appointRepresentative } from '../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({
  permission: 'huvela.intranet.boards_manage', operation: appointRepresentative,
  input: z.object({ spaceId: Id.schema, personId: Id.schema, startsOn: LocalDate.schema, endsOn: LocalDate.schema.nullish(), sourceDocument: z.string().max(300) }),
});
