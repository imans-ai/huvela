<script setup lang="ts">
import { PersonAvatar } from '../../../kernel/people-port';
/**
 * A colleague in the Directory's list: photo or initials, everyday name, a badge for a kind other
 * than employee, Job title, unit and work city of the first relationship, and how many more. The
 * whole card is one link to the colleague's card, at least 64px tall so it is easy to tap.
 */
import { computed } from 'vue';
import { type DirectoryCard, badgeOf } from './types';

const props = defineProps<{ card: DirectoryCard }>();

const { t } = useI18n();
const first = computed(() => props.card.relationships[0] ?? null);
const badge = computed(() => badgeOf(props.card));
const more = computed(() => Math.max(0, props.card.relationships.length - 1));
const line = computed(() => [first.value?.jobTitle, first.value?.unitName].filter((item): item is string => !!item).join(' · '));
</script>

<template>
  <NuxtLink
    :to="`/huvela/directory/${card.personId}`"
    class="flex min-h-16 items-center gap-3 rounded-md border border-default p-3 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary motion-safe:transition-colors"
  >
    <PersonAvatar
      :name="card.name"
      :photo-url="card.published.photoUrl ?? null"
      size="lg"
      aria-hidden="true"
    />
    <span class="flex min-w-0 flex-1 flex-col gap-0.5">
      <span class="flex min-w-0 items-center gap-2">
        <span class="truncate font-medium text-highlighted">{{ card.name }}</span>
        <span
          v-if="card.published.pronouns"
          class="shrink-0 text-sm text-muted"
        >{{ card.published.pronouns }}</span>
        <UBadge
          v-if="badge"
          :label="t(`huvela.people.directory.kinds.${badge}`)"
          color="neutral"
          variant="subtle"
          class="shrink-0"
        />
      </span>
      <span
        v-if="line"
        class="truncate text-sm text-muted"
      >{{ line }}</span>
      <span
        v-if="first?.workCity || more > 0"
        class="truncate text-sm text-muted"
      >
        <template v-if="first?.workCity">{{ first.workCity }}</template>
        <template v-if="first?.workCity && more > 0"> · </template>
        <template v-if="more > 0">{{ t('huvela.people.directory.list.more_relationships', { count: more }) }}</template>
      </span>
    </span>
    <UIcon
      name="i-lucide-chevron-right"
      class="size-5 shrink-0 text-muted"
      aria-hidden="true"
    />
  </NuxtLink>
</template>
