<script setup lang="ts">
import { PersonAvatar } from '../people-port';
/**
 * One row of the Inbox's History tab: what the item was, what the viewer decided, with an icon
 * beside the word, and when. The row is one button that opens it in the pane.
 */
import { useTimeFormat } from '../time';
import { type InboxHistoryItem, KIND_ICONS, OUTCOME_LOOK, itemContext, itemTitle } from './forms';

withDefaults(defineProps<{ item: InboxHistoryItem; active?: boolean; cursor?: boolean }>(), { active: false, cursor: false });
const emit = defineEmits<{ open: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const translate = (key: string, params?: Record<string, unknown>) => (params ? t(key, params) : t(key));
</script>

<template>
  <div
    class="relative border-b border-default"
    :class="active ? 'bg-elevated' : cursor ? 'bg-muted' : 'hover:bg-muted'"
  >
    <span
      v-if="active || cursor"
      aria-hidden="true"
      class="absolute inset-y-0 start-0 w-1"
      :class="active ? 'bg-primary' : 'bg-inverted'"
    />
    <button
      type="button"
      class="flex min-h-16 w-full min-w-0 items-start gap-3 px-4 py-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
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
          <span class="sr-only">{{ t(`huvela.inbox.kinds.${item.kind}`) }}: </span>{{ itemTitle(item, translate) }}
        </span>
        <span class="truncate text-sm text-muted">{{ itemContext(item, translate) }}</span>
        <span class="flex flex-wrap items-center gap-2">
          <UBadge
            :label="t(`huvela.inbox.outcomes.${item.outcome}`)"
            :color="OUTCOME_LOOK[item.outcome].color"
            :icon="OUTCOME_LOOK[item.outcome].icon"
            variant="subtle"
          />
          <time
            :datetime="item.decidedAt"
            class="text-sm text-muted"
          >{{ format.instant(item.decidedAt) }}</time>
        </span>
      </span>
    </button>
  </div>
</template>
