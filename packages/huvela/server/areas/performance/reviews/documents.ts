/**
 * Who reads a review's Result Document in the documents module: the subject
 * authorizer of kind `performance_review`, registered from the composition file, so that the
 * document inherits the review's rules instead of its Data Class. The reviewee, the Reviewing
 * Manager and HR read it once released; a line manager reads the Result Summary, not the document, and a manager higher up nothing.
 */
import type { SubjectAuthorizer } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { readReview } from './access';

export const reviewDocumentAuthorizer: SubjectAuthorizer = async (ctx, input) => {
  try {
    const reached = await readReview(ctx, input.subjectId);
    if (reached.row.state !== 'released') return 'denied';
    return reached.role === 'reviewee' || reached.role === 'reviewing_manager' || reached.role === 'hr' ? 'allowed' : 'denied';
  }
  catch (error) {
    if (error instanceof HuvelaError && (error.code === 'not_found' || error.code === 'no_permission' || error.code === 'no_access')) return 'denied';
    throw error;
  }
};
