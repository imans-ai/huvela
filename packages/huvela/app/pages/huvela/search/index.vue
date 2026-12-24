<script setup lang="ts">
/**
 * Search: one box, every module's own search, results grouped by source, five per group and "More
 * results" for one group. A source that could not answer is named as such, which is not the same as
 * finding nothing.
 */
import { computed } from 'vue';
import { SearchBox, outcomeOf, searchable, useSearchResults } from '../../../kernel/nav';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.search.page' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const route = useRoute();
const text = computed(() => (typeof route.query.q === 'string' ? route.query.q.trim() : ''));
const group = computed(() => (typeof route.query.group === 'string' && route.query.group !== '' ? route.query.group : undefined));
const results = useSearchResults(text, group);
</script>

<template>
  <ImansPage
    id="huvela-search"
    width="medium"
  >
    <SearchBox :initial="text" />
    <p
      v-if="!searchable(text)"
      class="text-muted"
    >
      {{ t('huvela.nav.search.hint') }}
    </p>
    <HuvelaRegion
      v-else
      :query="results"
      :empty="{ icon: 'i-lucide-search-x', title: t('huvela.nav.search.empty.title', { text }), description: t('huvela.nav.search.empty.description') }"
    >
      <template #default="{ data }">
        <p
          class="sr-only"
          aria-live="polite"
        >
          {{ t('huvela.nav.search.groups', { count: outcomeOf(data).found.length }) }}
        </p>
        <UAlert
          v-if="outcomeOf(data).unavailable.length > 0"
          color="warning"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="t('huvela.nav.search.unavailable.title')"
          :description="t('huvela.nav.search.unavailable.description', { sources: outcomeOf(data).unavailable.map(source => t(source.labelKey)).join(', ') })"
        />
        <UButton
          v-if="group"
          :label="t('huvela.nav.search.all_results')"
          :to="{ path: '/huvela/search', query: { q: text } }"
          icon="i-lucide-arrow-left"
          color="neutral"
          variant="outline"
          class="self-start"
        />
        <section
          v-for="found in outcomeOf(data).found"
          :key="found.key"
        >
          <ImansSectionHeader :title="t(found.labelKey)" />
          <ul
            role="list"
            class="flex flex-col gap-1"
          >
            <li
              v-for="hit in found.hits"
              :key="hit.href"
            >
              <NuxtLink
                :to="hit.href"
                class="flex min-h-12 items-center gap-3 rounded-md px-2 py-2 hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
              >
                <span class="min-w-0 flex-1 truncate text-sm text-highlighted">{{ hit.title }}</span>
              </NuxtLink>
            </li>
          </ul>
          <UButton
            v-if="found.more && !group"
            class="mt-2"
            :label="t('huvela.nav.search.more_results')"
            :to="{ path: '/huvela/search', query: { q: text, group: found.key } }"
            trailing-icon="i-lucide-chevron-right"
            color="neutral"
            variant="outline"
          />
        </section>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
