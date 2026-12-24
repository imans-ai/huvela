import { MANAGE_LIBRARY, library, libraryInputs } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { z } from 'zod';

export default defineHuvelaRoute({ permission: MANAGE_LIBRARY, input: libraryInputs.list.extend({ allFolders: z.literal('true').optional() }).transform(({ folderId, locale, allFolders }) => ({ ...(folderId ? { folderId } : {}), ...(locale ? { locale } : {}), allFolders: allFolders === 'true', manage: true })), operation: library });
