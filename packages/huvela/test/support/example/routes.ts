/**
 * Example module, part 3 of 3: its routes. In an area each one is a file under
 * `server/api/huvela/ui/<area>/`, whose default export is the `defineHuvelaRoute(...)` call:
 *
 * - `server/api/huvela/ui/example/notes.post.ts`       → `createNoteRoute`
 * - `server/api/huvela/ui/example/notes/[id].get.ts`   → `getNoteRoute` (`id` comes from the path)
 * - `server/api/huvela/ui/example/notes/[id].patch.ts` → `renameNoteRoute` (send `If-Match: "<version>"`)
 *
 * The Permissions must be declared in the module's Manifest fragment (checked in CI for real
 * route files; these example codes are not declared because the example has no Manifest).
 */
import { z } from 'zod';
import { defineHuvelaRoute } from '../../../server/kernel/http';
import { Id } from '../../../server/kernel/ids';
import { createNote, getNote, renameNote } from '.';

const title = z.string().trim().min(1).max(200);

export const createNoteRoute = defineHuvelaRoute({
  permission: 'huvela.example.manage',
  input: z.object({ title }),
  operation: createNote,
  status: 201,
});

export const getNoteRoute = defineHuvelaRoute({
  permission: 'huvela.example.view',
  input: z.object({ id: Id.schema }),
  operation: getNote,
});

export const renameNoteRoute = defineHuvelaRoute({
  permission: 'huvela.example.manage',
  input: z.object({ id: Id.schema, title }),
  operation: renameNote,
});
