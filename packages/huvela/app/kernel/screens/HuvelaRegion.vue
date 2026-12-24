<script setup lang="ts" generic="T">
/**
 * Renders a data region from an `HuvelaQuery`: the skeleton while loading, the empty state, the
 * error state with a retry, the not-found state, the no-access state, and the default slot (with
 * the data) once it is ready. A page never handles those states itself.
 *
 * @slot default - The data, rendered only when ready: `<template #default="{ data }">`.
 * @slot skeleton - Replaces the default loading rows.
 *
 * @example
 * <HuvelaRegion :query="requests" :empty="{ icon: 'i-lucide-plane', title: t('…'), description: t('…') }">
 *   <template #default="{ data }">…</template>
 * </HuvelaRegion>
 */
import type { HuvelaQuery } from './query';

/** Copy for a state, already translated. */
interface StateCopy {
  icon?: string;
  title: string;
  description?: string;
  actionLabel?: string;
  actionTo?: string;
}

const props = withDefaults(defineProps<{
  query: HuvelaQuery<T>;
  /** "Nothing exists yet." Say what will appear here and, when the viewer can, how to add it. */
  empty?: StateCopy;
  /** For a detail region whose record is gone. */
  notFound?: StateCopy;
  skeletonRows?: number;
}>(), {
  empty: undefined,
  notFound: undefined,
  skeletonRows: 3,
});

const slots = defineSlots<{
  default(props: { data: T }): unknown;
  skeleton?(): unknown;
}>();

const emit = defineEmits<{
  /** The empty state's action (`empty.actionLabel`) was pressed. */
  'empty-action': [];
}>();

const { t } = useI18n();

/** `no-access` is rendered here; the App Shell's component takes the other six. */
const shellStatus = computed(() => {
  const status = props.query.status;
  return status === 'no-access' ? 'error' : status;
});
/** Only read inside the default slot, which renders when the status is `ready`. */
const data = computed(() => props.query.data as T);
</script>

<template>
  <ImansEmptyState
    v-if="query.status === 'no-access'"
    icon="i-lucide-lock-keyhole"
    :heading-level="2"
    :title="t('huvela.nav.states.no_access.title')"
    :description="t('huvela.nav.states.no_access.description')"
  />
  <ImansPageStates
    v-else
    :status="shellStatus"
    :error="query.message"
    :empty="empty"
    :not-found="notFound"
    :skeleton-rows="skeletonRows"
    @retry="query.refresh()"
    @empty-action="emit('empty-action')"
  >
    <template
      v-if="slots.skeleton"
      #skeleton
    >
      <slot name="skeleton" />
    </template>
    <slot :data="data" />
  </ImansPageStates>
</template>
