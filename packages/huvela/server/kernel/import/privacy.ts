/**
 * The personal data the `import` kernel module holds, as Processing Registry declarations. Read by
 * the composition root.
 *
 * Uploaded files (in the Host's private storage, under keys that never leave the module) and the
 * staged rows hold whatever the registered sheets' columns hold: the classes are those of the
 * columns, so every class is listed, and the preview projects each column by its own class. They
 * exist to prepare the records an Organization brings when it starts: steps prior to and for the
 * performance of the employment contract, which the `contract` basis covers (LGPD art. 7,
 * V). They are disposed thirty days after the
 * run ends by the module's own due work, which keeps the run record with its counts and no values.
 * No export or erase handler: rows are not attached to a Person until committed, and they are gone
 * within thirty days.
 */
import { DATA_CLASSES, type ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import { importRow } from './schema';

export const privacy = [
  {
    activity: 'import.staged_rows',
    purposeKey: 'huvela.import.privacy.staged_rows',
    dataClasses: DATA_CLASSES,
    tables: [importRow],
    legalBasis: 'contract',
    retention: 'import.after_run_30_days',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
