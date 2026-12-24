<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { type Slot, api, copy, dateOffset, showTime } from './model';

const props = defineProps<{ typeKey: string; relationshipId: string; opener?: 'agent' }>();
const selected = defineModel<Slot | null>({ required: true });
const { t, locale } = useI18n();
const date = ref(dateOffset(1));
const query = computed(() => ({ from: date.value, to: date.value, typeKey: props.typeKey, relationshipId: props.relationshipId, opener: props.opener }));
const slots = useHuvelaQuery<Slot[]>(`${api}/slots`, { query, isEmpty: rows => !rows.length });
</script>

<template>
  <UFormField :label="t(`${copy}.day`)">
    <UInput
      v-model="date"
      type="date"
      @update:model-value="selected = null"
    />
  </UFormField>
  <HuvelaRegion
    :query="slots"
    :empty="{ title: t(`${copy}.no_slots`), icon: 'i-lucide-calendar-x' }"
  >
    <template #default="{ data }">
      <div class="flex flex-wrap gap-2">
        <UButton
          v-for="slot in data"
          :key="`${slot.start}:${slot.agentId}`"
          class="min-h-16"
          :variant="selected?.start === slot.start && selected?.agentId === slot.agentId ? 'solid' : 'outline'"
          :aria-pressed="selected?.start === slot.start && selected?.agentId === slot.agentId"
          :label="[showTime(slot.start, locale, slot.zone), slot.agentName].filter(Boolean).join(' · ')"
          @click="selected = slot"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
