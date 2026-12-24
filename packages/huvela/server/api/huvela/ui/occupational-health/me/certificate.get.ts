import { z } from 'zod';
import { myExamCertificate } from '../../../../../areas/occupational-health';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: z.object({ id: Id.schema }), operation: myExamCertificate });
