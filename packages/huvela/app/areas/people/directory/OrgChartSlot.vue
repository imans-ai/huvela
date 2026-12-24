<script setup lang="ts">
import { PersonAvatar } from '../../../kernel/people-port';
/**
 * One person in the org chart: a link to their card with initials, name and Job; or, for someone a
 * Visibility Restriction hides, a placeholder that keeps the box without telling anything about
 * them.
 */
import type { ChartSlot } from './types';

defineProps<{
  entry: ChartSlot;
  /** A short label before the name ("Head", "Acting"). */
  role?: string | null;
}>();

const { t } = useI18n();
</script>

<template>
  <NuxtLink
    v-if="entry.kind === 'person'"
    :to="`/huvela/directory/${entry.personId}`"
    class="flex min-h-11 min-w-0 items-center gap-2 rounded-md px-1 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary motion-safe:transition-colors"
  >
    <PersonAvatar
      :person-id="entry.personId"
      :name="entry.name"
      size="sm"
      aria-hidden="true"
    />
    <span class="flex min-w-0 flex-col">
      <span class="truncate text-sm font-medium text-highlighted">
        <template v-if="role">{{ role }}: </template>{{ entry.name }}
      </span>
      <span
        v-if="entry.jobTitle || entry.badge"
        class="truncate text-xs text-muted"
      >
        {{ [entry.jobTitle, entry.badge ? t(`huvela.people.directory.kinds.${entry.badge}`) : null].filter(Boolean).join(' · ') }}
      </span>
    </span>
  </NuxtLink>
  <span
    v-else
    class="flex min-h-11 min-w-0 items-center gap-2 px-1 text-sm text-muted"
  >
    <span
      class="flex size-8 shrink-0 items-center justify-center rounded-full border border-dashed border-default"
      aria-hidden="true"
    >
      <UIcon
        name="i-lucide-user-round"
        class="size-4"
      />
    </span>
    <span class="truncate">
      <template v-if="role">{{ role }}: </template>{{ t('huvela.people.directory.restricted.name') }}
    </span>
  </span>
</template>
