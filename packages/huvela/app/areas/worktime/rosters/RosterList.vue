<script setup lang="ts">
/**
 * The rosters the viewer plans, newest range first: name, Crews, range, the version in force and
 * whether the draft holds unpublished changes. A row opens the roster (`select`).
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useRosters } from './queries';

defineProps<{ selected: string | null }>();
const emit = defineEmits<{ select: [string] }>();

const { t, locale } = useI18n();
const KEY = 'huvela.worktime.rosters';
const rows = useRosters();

const dayFormat = computed(() => new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short', timeZone: 'UTC' }));
const day = (date: string) => dayFormat.value.format(new Date(`${date}T00:00:00Z`));
const empty = computed(() => ({ icon: 'i-lucide-calendar-range', title: t(`${KEY}.list.empty_title`), description: t(`${KEY}.list.empty_description`) }));
</script>

<template>
  <HuvelaRegion
    :query="rows"
    :empty="empty"
  >
    <template #default="{ data }">
      <ul
        class="flex flex-col gap-2"
        :aria-label="t(`${KEY}.list.caption`)"
      >
        <li
          v-for="row in data"
          :key="row.id"
        >
          <button
            type="button"
            class="flex min-h-16 w-full flex-col gap-1 rounded-md border px-3 py-2 text-start focus-visible:outline-2 focus-visible:outline-primary"
            :class="row.id === selected ? 'border-primary bg-primary/5' : 'border-default'"
            :aria-current="row.id === selected ? 'true' : undefined"
            @click="emit('select', row.id)"
          >
            <span class="font-medium text-highlighted">{{ row.name }}</span>
            <span class="text-sm text-muted">{{ row.crews.map(crew => crew.name).join(', ') }} · {{ day(row.from) }} – {{ day(row.to) }}</span>
            <span class="flex flex-wrap items-center gap-2 text-sm">
              <span class="text-muted">{{ row.currentNumber ? t(`${KEY}.editor.in_force`, { number: row.currentNumber }) : t(`${KEY}.list.never_published`) }}</span>
              <UBadge
                v-if="row.unpublished"
                color="warning"
                variant="subtle"
                icon="i-lucide-pencil-line"
              >
                {{ t(`${KEY}.editor.unpublished`) }}
              </UBadge>
            </span>
          </button>
        </li>
      </ul>
    </template>
  </HuvelaRegion>
</template>
