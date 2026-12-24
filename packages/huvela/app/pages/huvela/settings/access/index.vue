<script setup lang="ts">
/**
 * Settings → Access profiles (ADR 0008): the named bundles of capabilities and Data Classes that
 * Grants give, as a card grid, the default profiles first. Each card shows whether the profile is
 * in force or retired, shipped by Huvela or the Organization's own, its version, its description
 * and its Grants in force; its menu opens the editor for the next version, duplicates it or retires
 * one of the Organization's own (confirmed). Search on the name, kept in `?q=`. One column on a
 * phone, two and three as the page widens.
 */
import { computed, ref, watch } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import { ProfileCard, type ProfileRow, profileName, useProfileActions, useProfiles } from '../../../../kernel/access';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.access.nav.profiles' }],
  permission: 'huvela.access.view',
});

const { t, te } = useI18n();
const route = useRoute();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.access.manage'));
const profiles = useProfiles();
const actions = useProfileActions();

const queryText = () => (typeof route.query.q === 'string' ? route.query.q : '');
const search = ref(queryText());
let typing: ReturnType<typeof setTimeout> | undefined;
watch(search, (value) => {
  clearTimeout(typing);
  typing = setTimeout(() => {
    const q = value.trim() || undefined;
    if (q !== (route.query.q ?? undefined)) void navigateTo({ query: { ...route.query, q } }, { replace: true });
  }, 250);
});
watch(() => route.query.q, () => {
  if (queryText() !== search.value.trim()) search.value = queryText();
});

const descriptionOf = (profile: ProfileRow) => {
  const key = profile.labelKey ? `${profile.labelKey}_description` : null;
  return profile.description ?? (key && te(key) ? t(key) : '');
};
function visible(rows: readonly ProfileRow[]): readonly ProfileRow[] {
  const term = search.value.trim().toLocaleLowerCase();
  if (term === '') return rows;
  return rows.filter(profile => `${profileName(profile, t)} ${descriptionOf(profile)}`.toLocaleLowerCase().includes(term));
}

async function duplicate(profile: ProfileRow) {
  if (await actions.duplicate(profile, profiles.data ?? [])) await profiles.refresh();
}

async function retire(profile: ProfileRow) {
  if (await actions.retire(profile)) await profiles.refresh();
}

const empty = computed(() => ({
  icon: 'i-lucide-shield',
  title: t('huvela.access.profiles.empty.title'),
  description: t('huvela.access.profiles.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-access-profiles"
    width="wide"
  >
    <template #toolbar>
      <ImansToolbar
        v-model:search="search"
        spacing="cards"
        :search-placeholder="t('huvela.access.profiles.search')"
        :hidden="profiles.status !== 'ready'"
      >
        <template
          v-if="canManage"
          #actions
        >
          <UButton
            :label="t('huvela.access.profiles.new')"
            icon="i-lucide-plus"
            color="primary"
            to="/huvela/settings/access/profiles/new"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="profiles"
      :empty="empty"
    >
      <template #skeleton>
        <div class="grid grid-cols-1 gap-6 @3xl:grid-cols-2 @5xl:grid-cols-3">
          <UCard
            v-for="index in 6"
            :key="index"
            :ui="{ body: 'p-6!' }"
          >
            <div class="flex flex-col gap-4">
              <div class="flex items-center justify-between">
                <USkeleton class="h-6 w-32" />
                <USkeleton class="h-5 w-16 rounded-full" />
              </div>
              <USkeleton class="h-4 w-24" />
              <USkeleton class="h-4 w-full" />
              <USkeleton class="h-4 w-3/4" />
              <USkeleton class="h-4 w-20" />
            </div>
          </UCard>
        </div>
      </template>
      <template #default="{ data }">
        <ImansNoResults
          v-if="visible(data).length === 0"
          :action-label="t('huvela.access.profiles.clear_search')"
          @clear-filters="search = ''"
        />
        <ul
          v-else
          class="grid grid-cols-1 gap-6 @3xl:grid-cols-2 @5xl:grid-cols-3"
          :aria-label="t('huvela.access.nav.profiles')"
        >
          <li
            v-for="profile in visible(data)"
            :key="profile.id"
          >
            <ProfileCard
              :profile="profile"
              :can-manage="canManage"
              @duplicate="duplicate"
              @retire="retire"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
