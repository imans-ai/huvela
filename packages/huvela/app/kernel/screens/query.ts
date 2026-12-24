/**
 * The one way a page reads from the screens API (`/api/huvela/ui/*`). A module's client entry wraps
 * it in a named composable (`useHomeCards()`, later `useMyRequests()`), and the page hands the
 * result to `HuvelaRegion`, which renders loading, empty, error, not-found and no-access for it.
 */
import { type MaybeRefOrGetter, computed, toValue, useId } from 'vue';
import { useAsyncData, useI18n, useRequestFetch } from '#imports';
import { type RegionStatus, describeFailure } from './failure';

/** Query-string values a screens-API route reads (it validates them with its own schema). */
export type QueryParams = Readonly<Record<string, string | number | boolean | undefined>>;

/**
 * The fetcher of the screens API. The response type comes from the module's client entry, which
 * mirrors its route (client code never imports server types, ADR 0010), so Nitro's route typing
 * is not used.
 */
export type ScreensFetch = (path: string, options?: {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  query?: QueryParams;
  body?: unknown;
  headers?: Record<string, string>;
}) => Promise<unknown>;

/** `$fetch` that forwards the session's cookies during server rendering. */
export function useScreensFetch(): ScreensFetch {
  return useRequestFetch() as unknown as ScreensFetch;
}

/** A read of the screens API in the shape `HuvelaRegion` renders. Its members are reactive getters. */
export interface HuvelaQuery<T> {
  /** The data, once `status` is `ready` or `empty`. */
  readonly data: T | undefined;
  readonly status: RegionStatus;
  /** The failure, translated, when `status` is `error` (the error state shows it). */
  readonly message: string | undefined;
  /** Reads again (the error state's retry). */
  refresh(): Promise<void>;
}

export interface HuvelaQueryOptions<R, T> {
  /** A scoped read stays idle until its required inputs exist. */
  readonly enabled?: MaybeRefOrGetter<boolean>;
  /** Query string; reactive values read again when they change. */
  readonly query?: MaybeRefOrGetter<QueryParams | undefined>;
  /** Shapes the response for the page (a pure function of the response). */
  readonly select?: (response: R) => T;
  /** Whether the data is "nothing yet", the empty state. */
  readonly isEmpty?: (data: T) => boolean;
  /** Skip server rendering for data only needed after the initial view. */
  readonly server?: boolean;
}

/**
 * Reads `path` from the screens API and describes the result as a region state:
 *
 * ```ts
 * const requests = useHuvelaQuery<RequestsResponse, Request[]>('/api/huvela/ui/time-off/my-requests', {
 *   select: response => response.items,
 *   isEmpty: items => items.length === 0,
 * });
 * ```
 *
 * A 403 is the `no-access` state, a 404 `not-found`, anything else `error` with its translated
 * message (an internal error shows the correlation id support needs).
 */
export function useHuvelaQuery<R, T = R>(path: MaybeRefOrGetter<string>, options: HuvelaQueryOptions<R, T> = {}): HuvelaQuery<T> {
  const { t } = useI18n();
  const fetcher = useScreensFetch();
  const enabled = computed(() => toValue(options.enabled) ?? true);
  const idleKey = options.enabled === undefined ? '' : `huvela:disabled:${useId()}`;
  const key = computed(() => enabled.value ? `huvela:${toValue(path)}:${JSON.stringify(toValue(options.query) ?? {})}` : idleKey);
  const request = useAsyncData(key, async () => enabled.value
    ? { response: await fetcher(toValue(path), { query: toValue(options.query) }) }
    : { response: undefined }, { server: options.server });

  const data = computed<T | undefined>(() => {
    const value = request.data.value?.response;
    if (!enabled.value || value === undefined || value === null) return undefined;
    const response = value as R;
    return options.select ? options.select(response) : (response as unknown as T);
  });
  const failure = computed(() => (enabled.value && request.error.value ? describeFailure(request.error.value) : null));
  const status = computed<RegionStatus>(() => {
    if (failure.value) return failure.value.state;
    if (data.value === undefined) return 'loading';
    return options.isEmpty?.(data.value) ? 'empty' : 'ready';
  });
  const message = computed(() => (failure.value ? t(failure.value.i18nKey, { ...failure.value.params }) : undefined));

  return {
    get data() {
      return data.value;
    },
    get status() {
      return status.value;
    },
    get message() {
      return message.value;
    },
    refresh: async () => { if (enabled.value) await request.refresh(); },
  };
}
