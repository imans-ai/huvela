<script setup lang="ts">
/**
 * One Access Profile in the card grid: its name (a link to the editor), whether it is in force or
 * retired, whether Huvela ships it or the Organization made it, its current version, two lines of
 * description and the Grants in force. Its row menu offers what the viewer may do: open it or make
 * its next version, duplicate it as a profile of the Organization's own, retire one of the
 * Organization's own (confirmed by the page).
 */
import type { DropdownMenuItem } from '@nuxt/ui';
import { computed } from 'vue';
import { type ProfileRow, profileName } from './forms';

const props = defineProps<{
  profile: ProfileRow;
  canManage: boolean;
}>();

const emit = defineEmits<{
  duplicate: [profile: ProfileRow];
  retire: [profile: ProfileRow];
}>();

const { t, te } = useI18n();

const name = computed(() => profileName(props.profile, t));
const editorPath = computed(() => `/huvela/settings/access/profiles/${props.profile.id}`);
const retired = computed(() => props.profile.state === 'retired');
const description = computed(() => {
  if (props.profile.description) return props.profile.description;
  const key = props.profile.labelKey ? `${props.profile.labelKey}_description` : null;
  return key && te(key) ? t(key) : '';
});

const items = computed<DropdownMenuItem[][]>(() => {
  const main: DropdownMenuItem[] = [
    props.canManage && !retired.value
      ? { label: t('huvela.access.profiles.new_version'), icon: 'i-lucide-git-commit-horizontal', to: editorPath.value }
      : { label: t('huvela.access.profiles.open'), icon: 'i-lucide-eye', to: editorPath.value },
  ];
  if (props.canManage) main.push({ label: t('huvela.access.profiles.duplicate.action'), icon: 'i-lucide-copy', onSelect: () => emit('duplicate', props.profile) });
  const groups = [main];
  if (props.canManage && !props.profile.isDefault && !retired.value) {
    groups.push([{ label: t('huvela.access.profiles.retire.action'), icon: 'i-lucide-archive', color: 'error', onSelect: () => emit('retire', props.profile) }]);
  }
  return groups;
});
</script>

<template>
  <UCard
    class="h-full"
    :ui="{ body: 'p-6! h-full' }"
  >
    <div class="flex h-full flex-col gap-3">
      <div class="flex items-start justify-between gap-2">
        <NuxtLink
          :to="editorPath"
          class="min-w-0 flex-1 truncate rounded-md text-lg font-semibold text-highlighted underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {{ name }}
        </NuxtLink>
        <UBadge
          :label="t(`huvela.access.profiles.states.${profile.state}`)"
          :color="retired ? 'neutral' : 'success'"
          :icon="retired ? 'i-lucide-archive' : 'i-lucide-circle-check'"
          variant="subtle"
          class="shrink-0"
        />
      </div>
      <div class="flex flex-wrap items-center gap-2 text-sm text-muted">
        <UBadge
          :label="profile.isDefault ? t('huvela.access.profiles.default') : t('huvela.access.profiles.custom')"
          color="neutral"
          variant="outline"
        />
        <span class="tabular-nums">{{ t('huvela.access.profiles.version', { number: profile.version }) }}</span>
      </div>
      <p
        class="line-clamp-2 min-h-10 text-sm text-dimmed"
        :title="description || undefined"
      >
        {{ description }}
      </p>
      <div class="mt-auto flex items-center justify-between gap-2 border-t border-default pt-2">
        <span class="flex items-center gap-2 text-xs tabular-nums text-dimmed">
          <UIcon
            name="i-lucide-key-round"
            class="size-4"
            aria-hidden="true"
          />
          {{ t('huvela.access.profiles.grant_count', profile.grantsInForce) }}
        </span>
        <UDropdownMenu
          :items="items"
          :content="{ align: 'end', side: 'bottom', sideOffset: 8 }"
        >
          <ImansIconButton
            icon="i-lucide-ellipsis-vertical"
            :label="t('huvela.access.profiles.menu', { name })"
            variant="ghost"
          />
        </UDropdownMenu>
      </div>
    </div>
  </UCard>
</template>
