<script setup lang="ts">
/**
 * The reading pane of one waiting item: its title, kind, who it is about and its due day, a link to
 * the owner's full page, the keyboard hints on a wide screen, and the owner's own pane from the
 * renderer registry (the case view, the Task panel, the acceptance) or the Inbox's default pane.
 * `acted` says the owner's command acted on it.
 */
import { computed } from 'vue';
import { useTimeFormat } from '../time';
import { type InboxItem, KIND_ICONS, dueColor, dueText, itemContext, itemTitle } from './forms';
import InboxDefaultPane from './InboxDefaultPane.vue';
import { inboxRenderers } from './renderers';

const props = withDefaults(defineProps<{
  item: InboxItem;
  /** Shows the keyboard shortcuts (wide screens). */
  hints?: boolean;
  /** The heading's id, for the region that names itself by it. */
  headingId?: string;
}>(), { hints: false, headingId: undefined });

const emit = defineEmits<{ acted: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const translate = (key: string, params?: Record<string, unknown>) => (params ? t(key, params) : t(key));
const pane = computed(() => inboxRenderers.rendererFor(props.item.source)?.pane ?? InboxDefaultPane);
const HINTS = [
  { keys: ['j', 'k'], label: 'huvela.inbox.keys.move' },
  { keys: ['Enter'], label: 'huvela.inbox.keys.open' },
  { keys: ['x'], label: 'huvela.inbox.keys.select' },
  { keys: ['Esc'], label: 'huvela.inbox.keys.list' },
] as const;
</script>

<template>
  <div class="flex flex-col gap-6">
    <header class="flex flex-col gap-3">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="flex min-w-0 items-start gap-3">
          <UIcon
            :name="KIND_ICONS[item.kind]"
            class="mt-1 size-5 shrink-0 text-muted"
            aria-hidden="true"
          />
          <div class="flex min-w-0 flex-col gap-1">
            <h2
              :id="headingId"
              class="font-heading text-lg font-medium text-highlighted"
            >
              {{ itemTitle(item, translate) }}
            </h2>
            <p class="text-sm text-muted">
              {{ itemContext(item, translate) }}
            </p>
            <p
              v-if="item.onBehalfOf"
              class="text-sm text-muted"
            >
              {{ t('huvela.inbox.on_behalf_of', { name: item.onBehalfOf }) }}
            </p>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <UBadge
            :label="dueText(item, translate, date => format.date(date))"
            :color="dueColor(item.due)"
            :icon="item.due === 'overdue' ? 'i-lucide-alarm-clock' : 'i-lucide-calendar'"
            variant="subtle"
          />
          <UButton
            v-if="item.link"
            :label="t('huvela.inbox.pane.full_page')"
            :to="item.link"
            icon="i-lucide-external-link"
            color="neutral"
            variant="outline"
          />
        </div>
      </div>
      <ul
        v-if="hints"
        class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted"
        :aria-label="t('huvela.inbox.keys.label')"
      >
        <li
          v-for="hint in HINTS"
          :key="hint.label"
          class="flex items-center gap-1"
        >
          <UKbd
            v-for="key in hint.keys"
            :key="key"
            :value="key"
          />
          <span>{{ t(hint.label) }}</span>
        </li>
      </ul>
    </header>
    <component
      :is="pane"
      :key="item.id"
      :item="item"
      @acted="emit('acted')"
    />
  </div>
</template>
