<script setup lang="ts">
import { PersonAvatar } from '../people-port';
/**
 * One row of the Inbox's list: what the item is, its kind and who it is about, its due day as a
 * badge with an icon, "standing in for …" for a Substitute, and, for an item that can be approved
 * with no input, a checkbox for the bulk bar. An item a bulk run refused shows the owner's reason.
 * The row is one button that opens the item; the keyboard cursor and the opened item are marked by
 * more than colour (a bar and `aria-current`).
 */
import { computed } from 'vue';
import { useTimeFormat } from '../time';
import { type InboxItem, KIND_ICONS, dueColor, dueText, itemContext, itemTitle } from './forms';

const props = withDefaults(defineProps<{
  item: InboxItem;
  /** Opened in the reading pane. */
  active?: boolean;
  /** Where the keyboard cursor is. */
  cursor?: boolean;
  /** Shows the bulk checkbox. */
  selectable?: boolean;
  checked?: boolean;
  /** Why the last bulk run refused it. */
  refusal?: string | null;
}>(), { active: false, cursor: false, selectable: false, checked: false, refusal: null });

const emit = defineEmits<{ open: []; toggle: [value: boolean] }>();

const { t } = useI18n();
const format = useTimeFormat();
const translate = (key: string, params?: Record<string, unknown>) => (params ? t(key, params) : t(key));
const title = computed(() => itemTitle(props.item, translate));
const due = computed(() => dueText(props.item, translate, date => format.date(date)));
</script>

<template>
  <div
    class="relative flex items-stretch border-b border-default"
    :class="active ? 'bg-elevated' : cursor ? 'bg-muted' : 'hover:bg-muted'"
  >
    <span
      v-if="active || cursor"
      aria-hidden="true"
      class="absolute inset-y-0 start-0 w-1"
      :class="active ? 'bg-primary' : 'bg-inverted'"
    />
    <div
      v-if="selectable"
      class="flex w-12 shrink-0 items-start justify-center pt-5"
    >
      <UCheckbox
        :model-value="checked"
        :aria-label="t('huvela.inbox.bulk.select_item', { name: title })"
        @update:model-value="(value) => emit('toggle', value === true)"
      />
    </div>
    <button
      type="button"
      class="flex min-h-16 min-w-0 flex-1 items-start gap-3 py-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      :class="selectable ? 'pe-4' : 'px-4'"
      :aria-current="active ? 'true' : undefined"
      data-inbox-row
      :data-id="item.id"
      @click="emit('open')"
    >
      <PersonAvatar
        v-if="item.party?.personId"
        :person-id="item.party.personId"
        :name="item.party.name"
        size="xs"
        class="mt-1 shrink-0"
        aria-hidden="true"
      />
      <UIcon
        v-else
        :name="KIND_ICONS[item.kind]"
        class="mt-1 size-5 shrink-0 text-muted"
        aria-hidden="true"
      />
      <span class="flex min-w-0 flex-1 flex-col gap-1">
        <span class="truncate text-sm font-medium text-highlighted">
          <span class="sr-only">{{ t(`huvela.inbox.kinds.${item.kind}`) }}: </span>{{ title }}
        </span>
        <span class="truncate text-sm text-muted">{{ itemContext(item, translate) }}</span>
        <span
          v-if="item.onBehalfOf"
          class="truncate text-sm text-muted"
        >
          {{ t('huvela.inbox.on_behalf_of', { name: item.onBehalfOf }) }}
        </span>
        <span class="flex flex-wrap items-center gap-2">
          <UBadge
            :label="due"
            :color="dueColor(item.due)"
            :icon="item.due === 'overdue' ? 'i-lucide-alarm-clock' : 'i-lucide-calendar'"
            variant="subtle"
          />
        </span>
        <span
          v-if="refusal"
          class="flex items-start gap-1 text-sm text-error"
        >
          <UIcon
            name="i-lucide-circle-alert"
            class="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          {{ refusal }}
        </span>
      </span>
    </button>
  </div>
</template>
