<script setup lang="ts">
/**
 * A Person as other screens show one: the everyday name with a photo or initials. Give it the name
 * a list already has, or only the Person's id and it reads the name itself; a civil name hidden by
 * a social name never reaches it. With `to`, it links to the record.
 *
 * A Person a Visibility Restriction hides from the viewer is shown as the restriction placeholder,
 * never linked: given only the id, the name lookup tells; a caller that passes a name passes
 * `restricted` when it knows.
 *
 * ```vue
 * <PersonChip :person-id="row.personId" :name="row.displayName" :to="`/huvela/people/${row.personId}`" />
 * ```
 */
import { computed, resolveComponent } from 'vue';
import { PersonAvatar } from '../../../../kernel/people-port';
import { useDisplayNames } from './queries';

const props = withDefaults(defineProps<{
  personId: string;
  /** The everyday name, when the caller has it; read by id otherwise. */
  name?: string | null;
  to?: string | null;
  size?: 'xs' | 'sm' | 'md';
  /** The caller knows the Person is hidden from this viewer. */
  restricted?: boolean;
}>(), {
  name: null,
  to: null,
  size: 'sm',
  restricted: false,
});

const { t } = useI18n();
const link = resolveComponent('NuxtLink');
const lookup = props.name || props.restricted ? null : useDisplayNames(() => [props.personId]);
const veiled = computed(() => props.restricted || (lookup?.isRestricted(props.personId) ?? false));
const shown = computed(() => (veiled.value
  ? t('huvela.people.directory.restricted.name')
  : props.name ?? lookup?.nameOf(props.personId) ?? t('huvela.people.identity_persons.chip.unknown')));
const target = computed(() => (veiled.value ? null : props.to));
</script>

<template>
  <component
    :is="target ? link : 'span'"
    :to="target ?? undefined"
    class="inline-flex min-w-0 items-center gap-2"
    :class="[target ? 'rounded-md text-highlighted hover:underline focus-visible:outline-2 focus-visible:outline-primary' : '', veiled ? 'text-muted' : '']"
  >
    <span
      v-if="veiled"
      class="flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed border-default"
      aria-hidden="true"
    >
      <UIcon
        name="i-lucide-user-round"
        class="size-3.5"
      />
    </span>
    <PersonAvatar
      v-else
      :person-id="personId"
      :name="shown"
      :size="size"
      aria-hidden="true"
    />
    <span class="truncate">{{ shown }}</span>
  </component>
</template>
