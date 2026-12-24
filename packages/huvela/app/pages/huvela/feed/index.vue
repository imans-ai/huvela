<script setup lang="ts">
/**
 * The intranet's reader page (`/huvela/feed`): the tabs All, Official and My Spaces, a Space
 * filter, and the feed in the decided order (pending confirmations, then pins, then newest first).
 * One column: on a phone the same list, confirmations first. A communicator or a Space owner starts
 * an announcement from here; anyone who may post writes a post for the Mural (or another Space they
 * post in) at the top. A pre-hire or former worker who reaches the page gets the empty state until
 * the Host filters navigation by session.
 */
import { computed, ref } from 'vue';
import { FEED_TABS, type FeedTab, FeedList, PostComposer, spaceName, useSpaces } from '../../../areas/intranet';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.intranet' }],
  permission: 'huvela.intranet.view',
});

const { t } = useI18n();
const route = useRoute();
const ALL_SPACES = 'all';

const activeTab = computed<FeedTab>(() => {
  const asked = String(route.query.tab ?? '');
  return FEED_TABS.find(item => item === asked) ?? 'all';
});
const tab = computed<string>({
  get: () => activeTab.value,
  set: value => void navigateTo({ query: { ...route.query, tab: value } }, { replace: true }),
});
const spaceFilter = computed<string>({
  get: () => (typeof route.query.space === 'string' && route.query.space ? route.query.space : ALL_SPACES),
  set: value => void navigateTo({ query: { ...route.query, space: value === ALL_SPACES ? undefined : value } }, { replace: true }),
});
const tabItems = computed(() => FEED_TABS.map(value => ({ value, label: t(`huvela.intranet.feed.tabs.${value}`) })));
const mine = useSpaces({ view: 'mine' });
const spaceItems = computed(() => [
  { value: ALL_SPACES, label: t('huvela.intranet.feed.all_spaces') },
  ...(mine.data?.items ?? []).map(item => ({ value: item.id, label: spaceName(item, t) })),
]);
const canAnnounce = computed(() => (mine.data?.items ?? []).some(item => item.canAnnounce));
const filter = computed(() => ({ tab: activeTab.value, ...(spaceFilter.value === ALL_SPACES ? {} : { spaceId: spaceFilter.value }) }));
/** Bumped after a post, so the feed reads again with it at the top. */
const round = ref(0);

async function afterPost() {
  round.value += 1;
  await mine.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-feed"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-newspaper"
        :title="t('huvela.intranet.nav.intranet')"
        :description="t('huvela.intranet.feed.description')"
      />
    </template>
    <div class="flex flex-col gap-6">
      <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-end @3xl:justify-between">
        <UTabs
          v-model="tab"
          :items="tabItems"
          :content="false"
          variant="link"
          class="w-full overflow-x-auto"
        />
        <div class="flex flex-wrap items-end gap-2">
          <UButton
            to="/huvela/library"
            icon="i-lucide-library"
            color="neutral"
            variant="ghost"
            :label="t('huvela.intranet.breadcrumbs.library')"
          />
          <UButton
            to="/huvela/events"
            icon="i-lucide-calendar-days"
            color="neutral"
            variant="ghost"
            :label="t('huvela.intranet.breadcrumbs.events')"
          />
          <USelect
            v-model="spaceFilter"
            :items="spaceItems"
            :aria-label="t('huvela.intranet.feed.space_filter')"
          />
          <UButton
            v-if="canAnnounce"
            icon="i-lucide-plus"
            :label="t('huvela.intranet.feed.new_announcement')"
            :to="spaceFilter === 'all' ? '/huvela/intranet/announcements/new' : `/huvela/intranet/announcements/new?space=${spaceFilter}`"
          />
        </div>
      </div>
      <PostComposer
        v-if="activeTab !== 'official'"
        @posted="afterPost"
      />
      <FeedList
        :key="round"
        :filter="filter"
      />
    </div>
  </ImansPage>
</template>
