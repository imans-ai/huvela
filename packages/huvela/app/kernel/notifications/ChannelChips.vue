<script setup lang="ts">
/**
 * Channel chips, shared by both notification preference pages. As badges, they are a row's compact
 * delivery summary. Otherwise they are toggle buttons with `aria-pressed`, reachable with Tab and
 * pressed with Enter or Space: a Required channel is pressed and locked, with its reason below; a
 * channel this installation cannot deliver, or that the Organization does not use for the type, is
 * disabled with its hint. The chips wrap on a narrow screen.
 */
import { computed, useId } from 'vue';
import { CHANNEL_ICONS, type ChannelChip } from './delivery';
import type { Channel } from './wire';

const props = withDefaults(defineProps<{
  chips: readonly ChannelChip[];
  /** The group's accessible name ("Channels"). */
  label: string;
  /** A summary: badges, no buttons. */
  badges?: boolean;
  /** Disables every chip, while a change is saved. */
  disabled?: boolean;
}>(), {
  badges: false,
  disabled: false,
});

const emit = defineEmits<{ toggle: [channel: Channel] }>();

const { t } = useI18n();
const id = useId();

const hints = computed(() => props.chips.filter(chip => chip.hintKey !== null));
const hintId = (channel: Channel) => `${id}-${channel}`;

function trailingIcon(chip: ChannelChip): string | undefined {
  if (chip.locked) return 'i-lucide-lock';
  if (chip.unavailable) return 'i-lucide-circle-off';
  return undefined;
}
</script>

<template>
  <ul
    v-if="badges"
    role="list"
    :aria-label="label"
    class="flex flex-wrap items-center gap-2"
  >
    <li
      v-for="chip in chips"
      :key="chip.channel"
    >
      <UBadge
        :icon="CHANNEL_ICONS[chip.channel]"
        :trailing-icon="trailingIcon(chip)"
        :label="t(`huvela.notifications.channels.${chip.channel}`)"
        :title="chip.hintKey ? t(chip.hintKey) : undefined"
        color="neutral"
        variant="subtle"
      />
    </li>
  </ul>
  <div
    v-else
    class="flex flex-col gap-3"
  >
    <div
      role="group"
      :aria-label="label"
      class="flex flex-wrap gap-2"
    >
      <UButton
        v-for="chip in chips"
        :key="chip.channel"
        :icon="CHANNEL_ICONS[chip.channel]"
        :trailing-icon="trailingIcon(chip) ?? (chip.selected ? 'i-lucide-check' : undefined)"
        :label="t(`huvela.notifications.channels.${chip.channel}`)"
        :color="chip.selected ? 'primary' : 'neutral'"
        :variant="chip.selected ? 'soft' : 'outline'"
        :aria-pressed="chip.selected"
        :aria-describedby="chip.hintKey ? hintId(chip.channel) : undefined"
        :disabled="disabled || chip.disabled"
        class="min-h-11"
        @click="emit('toggle', chip.channel)"
      />
    </div>
    <ul
      v-if="hints.length > 0"
      role="list"
      class="flex flex-col gap-1 text-sm text-muted"
    >
      <li
        v-for="chip in hints"
        :id="hintId(chip.channel)"
        :key="chip.channel"
        class="flex items-start gap-2"
      >
        <UIcon
          :name="trailingIcon(chip) ?? 'i-lucide-info'"
          class="mt-0.5 size-4 shrink-0"
          aria-hidden="true"
        />
        <span>{{ t(`huvela.notifications.channels.${chip.channel}`) }}: {{ chip.hintKey ? t(chip.hintKey) : '' }}</span>
      </li>
    </ul>
  </div>
</template>
