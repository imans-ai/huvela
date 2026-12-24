import { contactInput, enrol } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.alumni.participate', input: contactInput.extend({ requestId: Id.schema }), operation: enrol });
