import { profile } from '../../areas/career';
import { holdingChanged, pathEnrolmentKind, pathKind, reconcilePaths, trainingCompleted } from '../../areas/learning';
import { registerSharedCareerJobs } from '../../areas/learning/ports';
import { HuvelaError } from '../../kernel/errors';
import { subjectKinds } from '../../kernel/ids';
import { subscribe } from '../../kernel/outbox';
import { register as registerDevelopment } from './development';

export function register(): void {
  registerDevelopment();
  registerSharedCareerJobs(async (ctx, input) => {
    try {
      const view = await profile(ctx, input);
      return view?.interests?.flatMap(({ target, state }) => state === 'active' && target.kind === 'job' ? [target.ref] : []) ?? [];
    }
    catch (error) {
      if (!HuvelaError.is(error) || !['no_access', 'no_permission', 'not_found'].includes(error.code)) throw error;
      return [];
    }
  });
  subjectKinds.register(pathKind, 'learning');
  subjectKinds.register(pathEnrolmentKind, 'learning');
  subscribe(trainingCompleted, {
    name: 'learning.reconcilePathFromRecord',
    async handle(ctx, { data }) {
      await reconcilePaths(ctx, data);
    },
  });
  subscribe(holdingChanged, {
    name: 'learning.reconcilePathFromHolding',
    async handle(ctx, { data }) {
      await reconcilePaths(ctx, data);
    },
  });
}
