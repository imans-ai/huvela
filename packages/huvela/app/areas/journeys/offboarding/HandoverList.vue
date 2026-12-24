<script setup lang="ts">
/**
 * The Work Hand-over of an Offboarding Case: each topic with who takes it, its state and its due
 * day, and the edit form for whoever may fill it. On a phone each topic is one block; nothing here
 * reassigns work in another module.
 */
import { computed, ref } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import HandoverForm from './HandoverForm.vue';
import type { HandoverItemView } from './types';

const props = defineProps<{ caseId: string; version: number; items: readonly HandoverItemView[]; editable: boolean }>();
const emit = defineEmits<{ saved: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const KEY = 'huvela.journeys.offboarding.handover';
const editing = ref(false);

const COLORS: Readonly<Record<HandoverItemView['state'], 'neutral' | 'info' | 'success'>> = { open: 'neutral', agreed: 'info', done: 'success', not_needed: 'neutral' };
const ICONS: Readonly<Record<HandoverItemView['state'], string>> = { open: 'i-lucide-circle-dashed', agreed: 'i-lucide-handshake', done: 'i-lucide-check', not_needed: 'i-lucide-circle-slash' };
const settled = computed(() => props.items.filter(item => item.state === 'done' || item.state === 'not_needed').length);
</script>

<template>
  <section class="flex flex-col gap-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex flex-col gap-1">
        <h3 class="font-heading text-base font-medium text-highlighted">
          {{ t(`${KEY}.title`) }}
        </h3>
        <p
          v-if="items.length > 0"
          class="text-sm text-muted"
        >
          {{ t(`${KEY}.progress`, { done: settled, total: items.length }) }}
        </p>
      </div>
      <UButton
        v-if="editable"
        icon="i-lucide-pencil"
        color="neutral"
        variant="outline"
        :label="t(`${KEY}.edit`)"
        @click="editing = true"
      />
    </div>
    <p
      v-if="items.length === 0"
      class="text-sm text-muted"
    >
      {{ t(`${KEY}.empty`) }}
    </p>
    <ul
      v-else
      role="list"
      class="flex flex-col divide-y divide-default"
    >
      <li
        v-for="item in items"
        :key="item.id"
        class="flex min-h-16 flex-col gap-1 py-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
      >
        <span class="flex flex-col gap-1">
          <span class="font-medium text-highlighted">{{ item.topic }}</span>
          <span
            v-if="item.description"
            class="text-sm text-muted"
          >{{ item.description }}</span>
          <span class="text-sm text-muted">
            {{ item.successorName ? t(`${KEY}.successor_named`, { name: item.successorName }) : t(`${KEY}.no_successor`) }}
            <template v-if="item.dueOn"> · {{ t(`${KEY}.due`, { date: format.date(item.dueOn) }) }}</template>
          </span>
        </span>
        <UBadge
          :icon="ICONS[item.state]"
          :label="t(`${KEY}.states.${item.state}`)"
          :color="COLORS[item.state]"
          variant="subtle"
        />
      </li>
    </ul>
    <HandoverForm
      v-model:open="editing"
      :case-id="caseId"
      :version="version"
      :items="items"
      @saved="emit('saved')"
    />
  </section>
</template>
