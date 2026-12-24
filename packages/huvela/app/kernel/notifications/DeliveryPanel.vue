<script setup lang="ts">
/**
 * The delivery panel, shared by both notification preference pages: one type's channels as toggle
 * chips in a form slideover. Required channels are pressed and locked with their reason; a channel
 * this installation cannot deliver is disabled with a hint. Pressing a chip changes the draft only;
 * Save hands the chosen channels to the page, which saves them through its existing command. The
 * panel ends with the reset to the default, which the page names ("Reset to the Organization's
 * default" for a person). Everything works from the keyboard: Tab between chips, Enter or Space to
 * press one, Enter to save, Escape to close. Full width on a phone.
 */
import { computed, ref, watch } from 'vue';
import ChannelChips from './ChannelChips.vue';
import { channelChips, sameChannels, toggleChannel } from './delivery';
import type { Channel, ChannelOffer, RequiredChannel } from './wire';

const props = withDefaults(defineProps<{
  /** The type's name. */
  title: string;
  /** What the choice changes, above the chips. */
  intro?: string;
  offers: readonly ChannelOffer[];
  /** The channels chosen now. */
  selected: readonly Channel[];
  required: readonly RequiredChannel[];
  /** The channels that may be chosen at all (a person: the Organization's); every offered one when left out. */
  allowed?: readonly Channel[];
  /** Offer the reset (the type is customised). */
  resettable?: boolean;
  resetLabel: string;
  pending?: boolean;
  /** Why the last save was refused. */
  error?: string | null;
}>(), {
  intro: undefined,
  allowed: undefined,
  resettable: false,
  pending: false,
  error: null,
});

const emit = defineEmits<{ save: [channels: Channel[]]; reset: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'huvela-notification-delivery';
const draft = ref<Channel[]>([...props.selected]);

watch(open, (opened) => {
  if (opened) draft.value = [...props.selected];
});

const chips = computed(() => channelChips({ offers: props.offers, selected: draft.value, required: props.required, allowed: props.allowed }));
const chosen = computed(() => chips.value.filter(chip => chip.selected).map(chip => chip.channel));
const dirty = computed(() => !sameChannels(chosen.value, props.selected));

function onToggle(channel: Channel) {
  draft.value = toggleChannel(chips.value, channel);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="title"
    :form-id="formId"
    :loading="pending"
    :dirty="dirty"
  >
    <template
      v-if="intro"
      #intro
    >
      {{ intro }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-6"
      @submit.prevent="emit('save', chosen)"
    >
      <fieldset class="flex flex-col gap-3">
        <legend class="mb-3 text-sm font-medium text-highlighted">
          {{ t('huvela.notifications.delivery.channels') }}
        </legend>
        <ChannelChips
          :chips="chips"
          :label="t('huvela.notifications.delivery.channels')"
          :disabled="pending"
          @toggle="onToggle"
        />
        <p
          v-if="chosen.length === 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.notifications.delivery.none_chosen') }}
        </p>
      </fieldset>
      <ImansFormError :message="error" />
      <div
        v-if="resettable"
        class="border-t border-default pt-4"
      >
        <UButton
          type="button"
          icon="i-lucide-rotate-ccw"
          :label="resetLabel"
          color="neutral"
          variant="ghost"
          :disabled="pending"
          @click="emit('reset')"
        />
      </div>
    </form>
  </ImansFormSlideover>
</template>
