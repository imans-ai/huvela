<script setup lang="ts">
/**
 * The Inbox on a phone or a narrow container: one item at a time. A progress header ("3 of 12")
 * with the previous and next items and a way back to the list; approve in one tap for an item that
 * needs no input, else the owner's own pane with its form; after a decision the page moves to the
 * next item. With nothing waiting it says "All clear". The change of item fades, and not at all
 * under reduced motion.
 */
import { computed } from 'vue';
import type { InboxItem } from './forms';
import InboxItemPane from './InboxItemPane.vue';
import { inboxRenderers } from './renderers';

const props = withDefaults(defineProps<{
  /** The waiting items, in list order. */
  items: readonly InboxItem[];
  /** The item shown. */
  current: InboxItem | null;
  /** An approval is running. */
  approving?: boolean;
  /** Why the last one-tap approval was refused. */
  refusal?: string | null;
}>(), { approving: false, refusal: null });

const emit = defineEmits<{
  open: [id: string];
  approve: [item: InboxItem];
  acted: [];
  list: [];
  history: [];
}>();

const { t } = useI18n();
const index = computed(() => (props.current ? props.items.findIndex(item => item.id === props.current!.id) : -1));
const previous = computed(() => (index.value > 0 ? props.items[index.value - 1] ?? null : null));
const next = computed(() => (index.value >= 0 ? props.items[index.value + 1] ?? null : null));
const oneTap = computed(() => (props.current ? inboxRenderers.approvalOf(props.current) !== null : false));
</script>

<template>
  <div class="flex flex-col gap-6 p-4">
    <ImansEmptyState
      v-if="items.length === 0 || !current"
      icon="i-lucide-circle-check-big"
      :heading-level="2"
      :title="t('huvela.inbox.focus.all_clear.title')"
      :description="t('huvela.inbox.focus.all_clear.description')"
      :action-label="t('huvela.inbox.focus.all_clear.history')"
      action-icon="i-lucide-history"
      @action="emit('history')"
    />
    <template v-else>
      <div class="flex flex-col gap-3">
        <div class="flex items-center justify-between gap-3">
          <p
            class="text-sm font-medium text-highlighted tabular-nums"
            aria-live="polite"
          >
            {{ t('huvela.inbox.focus.progress', { position: index + 1, total: items.length }) }}
          </p>
          <UButton
            :label="t('huvela.inbox.focus.show_list')"
            icon="i-lucide-list"
            color="neutral"
            variant="outline"
            @click="emit('list')"
          />
        </div>
        <div class="grid grid-cols-2 gap-3">
          <UButton
            :label="t('huvela.inbox.focus.previous')"
            :disabled="!previous"
            icon="i-lucide-chevron-left"
            color="neutral"
            variant="outline"
            class="min-h-12 justify-center"
            @click="previous && emit('open', previous.id)"
          />
          <UButton
            :label="t('huvela.inbox.focus.next')"
            :disabled="!next"
            trailing-icon="i-lucide-chevron-right"
            color="neutral"
            variant="outline"
            class="min-h-12 justify-center"
            @click="next && emit('open', next.id)"
          />
        </div>
      </div>
      <Transition
        mode="out-in"
        enter-active-class="motion-safe:transition-opacity motion-safe:duration-200 motion-reduce:transition-none"
        enter-from-class="opacity-0"
        leave-active-class="motion-safe:transition-opacity motion-safe:duration-150 motion-reduce:transition-none"
        leave-to-class="opacity-0"
      >
        <div
          :key="current.id"
          class="flex flex-col gap-4"
        >
          <div
            v-if="oneTap"
            class="flex flex-col gap-2"
          >
            <UButton
              :label="t('huvela.inbox.focus.approve')"
              :loading="approving"
              icon="i-lucide-check"
              color="primary"
              class="min-h-16 w-full justify-center"
              @click="current && emit('approve', current)"
            />
            <p
              v-if="refusal"
              class="flex items-start gap-1 text-sm text-error"
              role="alert"
            >
              <UIcon
                name="i-lucide-circle-alert"
                class="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              {{ refusal }}
            </p>
          </div>
          <InboxItemPane
            :item="current"
            @acted="emit('acted')"
          />
        </div>
      </Transition>
    </template>
  </div>
</template>
