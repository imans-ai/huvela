<script setup lang="ts">
/**
 * Celebrations as a list: a birthday by day and month, never the year; a work anniversary with its
 * years unless the person hides the number. Nobody is labelled as on leave or in notice. Shared by
 * the Home card and the wall.
 */
import { dayAndMonth, personName } from './labels';
import type { Celebration } from './types';

defineProps<{ items: readonly Celebration[] }>();
const { t, locale } = useI18n();

function line(item: Celebration): string {
  const name = personName(item.person, t);
  if (item.kind === 'birthday') return t('huvela.recognition.celebrations.birthday', { name });
  if (item.years === null) return t('huvela.recognition.celebrations.anniversary', { name });
  return t('huvela.recognition.celebrations.anniversary_years', { name, years: item.years }, item.years);
}
</script>

<template>
  <ul class="flex flex-col gap-1">
    <li
      v-for="item in items"
      :key="`${item.kind}:${item.person.personId}:${item.on}`"
      class="flex min-h-11 items-center gap-3"
    >
      <UIcon
        :name="item.kind === 'birthday' ? 'i-lucide-cake' : 'i-lucide-party-popper'"
        class="size-5 shrink-0 text-primary"
        aria-hidden="true"
      />
      <div class="flex min-w-0 flex-col">
        <span class="text-sm text-highlighted">{{ line(item) }}</span>
        <span class="text-sm text-muted">{{ dayAndMonth(item.on, locale) }}</span>
      </div>
    </li>
  </ul>
</template>
