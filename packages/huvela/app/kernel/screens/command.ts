/**
 * The one way a form or an action changes state through the screens API. A module's client entry
 * wraps it in a named composable (`useRequestTimeOff()`), and the form reads `pending`, `message`
 * and `fields` from it.
 *
 * Forms follow the App Shell (an `ImansFormSlideover` with a `UForm` validated by the same zod
 * schema shape as the route): on submit the form calls `run(state)`. On success it gets the
 * result; on failure it gets `undefined`, `message` holds the translated failure for an
 * `ImansFormError` and `fields` names the inputs the server refused.
 */
import { type MaybeRefOrGetter, ref, shallowRef, toValue } from 'vue';
import { useI18n } from '#imports';
import { type Failure, describeFailure } from './failure';
import { useScreensFetch } from './query';

export interface CommandRunOptions {
  /** The version the screen last read (`If-Match`); a newer one on the server is a conflict. */
  readonly expectedVersion?: number;
  /** For a creating command: a repeat with the same key returns the first result. */
  readonly idempotencyKey?: string;
}

/** A command of the screens API, ready to run. Its members are reactive getters. */
export interface HuvelaCommand<I, O> {
  readonly pending: boolean;
  readonly failure: Failure | null;
  /** The failure, translated. */
  readonly message: string | undefined;
  /** Dotted paths of the inputs an `invalid_input` names. */
  readonly fields: readonly string[];
  /** Runs the command; `undefined` when it failed (see `failure`). */
  run(input: I, options?: CommandRunOptions): Promise<O | undefined>;
}

/**
 * ```ts
 * const request = useHuvelaCommand<NewRequest, RequestView>('POST', '/api/huvela/ui/time-off/requests');
 * const created = await request.run(state, { idempotencyKey });
 * ```
 */
export function useHuvelaCommand<I, O>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: MaybeRefOrGetter<string>,
): HuvelaCommand<I, O> {
  const { t } = useI18n();
  const fetcher = useScreensFetch();
  const pending = ref(false);
  const failure = shallowRef<Failure | null>(null);

  async function run(input: I, options: CommandRunOptions = {}): Promise<O | undefined> {
    pending.value = true;
    failure.value = null;
    const headers: Record<string, string> = {};
    if (options.expectedVersion !== undefined) headers['if-match'] = `"${options.expectedVersion}"`;
    if (options.idempotencyKey !== undefined) headers['idempotency-key'] = options.idempotencyKey;
    try {
      return await fetcher(toValue(path), { method, body: input, headers }) as O;
    }
    catch (error) {
      failure.value = describeFailure(error);
      return undefined;
    }
    finally {
      pending.value = false;
    }
  }

  return {
    get pending() {
      return pending.value;
    },
    get failure() {
      return failure.value;
    },
    get message() {
      return failure.value ? t(failure.value.i18nKey, { ...failure.value.params }) : undefined;
    },
    get fields() {
      return failure.value?.fields ?? [];
    },
    run,
  };
}
