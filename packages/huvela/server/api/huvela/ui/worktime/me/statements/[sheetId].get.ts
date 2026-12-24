import { closingInputs, mySheetStatement } from '../../../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: closingInputs.sheetRef,
  operation: mySheetStatement,
});
