import { attendanceInput, recordAttendance } from '../../../../areas/learning';
import { ANY_SESSION, defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: ANY_SESSION, input: attendanceInput, operation: recordAttendance });
