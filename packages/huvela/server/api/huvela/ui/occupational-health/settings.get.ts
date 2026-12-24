import { z } from 'zod';
import { monitoringProtocols } from '../../../../areas/occupational-health';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.occupational_health.configure', input: z.object({}), operation: monitoringProtocols });
