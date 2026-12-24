<script setup lang="ts">
/**
 * One Notification Type as a row of a category card: its name with a Default or Custom badge (and,
 * on the Organization's page, a Sensitive one), the line that says when it is sent, the compact
 * delivery summary as channel chips, and the page's controls (a switch and the "Edit delivery"
 * button) in the `controls` slot. One column on a phone, at least `min-h-16`.
 */
import ChannelChips from './ChannelChips.vue';
import type { ChannelChip } from './delivery';

withDefaults(defineProps<{
  label: string;
  description?: string | null;
  customised: boolean;
  sensitive?: boolean;
  /** The channels that reach the recipient now. */
  summary: readonly ChannelChip[];
  /** Said instead of the chips when no channel reaches anybody. */
  offLabel: string;
  /** Said under the summary when a Required channel keeps it on. */
  lockedLabel?: string | null;
}>(), {
  description: null,
  sensitive: false,
  lockedLabel: null,
});

const { t } = useI18n();
</script>

<template>
  <div class="flex min-h-16 flex-col gap-3 p-4 @3xl:flex-row @3xl:items-center">
    <div class="flex min-w-0 flex-1 flex-col gap-2">
      <div class="flex flex-wrap items-center gap-2">
        <span class="font-medium text-highlighted">{{ label }}</span>
        <UBadge
          :label="customised ? t('huvela.notifications.source.custom') : t('huvela.notifications.source.default')"
          :color="customised ? 'primary' : 'neutral'"
          variant="subtle"
        />
        <UBadge
          v-if="sensitive"
          icon="i-lucide-eye-off"
          :label="t('huvela.notifications.settings.sensitive')"
          color="warning"
          variant="subtle"
        />
      </div>
      <p
        v-if="description"
        class="text-sm text-muted"
      >
        {{ description }}
      </p>
      <ChannelChips
        v-if="summary.length > 0"
        :chips="summary"
        :label="t('huvela.notifications.delivery.summary')"
        badges
      />
      <p
        v-else
        class="text-sm text-muted"
      >
        {{ offLabel }}
      </p>
      <p
        v-if="lockedLabel"
        class="flex items-center gap-2 text-sm text-muted"
      >
        <UIcon
          name="i-lucide-lock"
          class="size-4 shrink-0"
          aria-hidden="true"
        />
        {{ lockedLabel }}
      </p>
    </div>
    <div class="flex shrink-0 items-center gap-3">
      <slot name="controls" />
    </div>
  </div>
</template>
