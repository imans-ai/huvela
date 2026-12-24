<script setup lang="ts">
import { computed } from 'vue';
import { SearchBox } from '../../../kernel/nav';
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { type LibraryPage, endpoint, key } from './model';

const { t, locale } = useI18n();
const route = useRoute();
const tabs = computed(() => [{ label: t(`${key}.items`), value: 'items' }, { label: t(`${key}.articles`), value: 'articles' }]);
const tab = computed({
  get: () => route.query.tab === 'articles' ? 'articles' : 'items',
  set: (value: string) => { void navigateTo({ path: '/huvela/library', query: value === 'articles' ? { tab: value } : {} }); },
});
const folderId = computed(() => typeof route.query.folder === 'string' && tab.value === 'items' ? route.query.folder : undefined);
const url = computed(() => `${endpoint}?${new URLSearchParams({ tab: tab.value, locale: locale.value, ...(folderId.value ? { folderId: folderId.value } : {}) })}`);
const page = useHuvelaQuery<LibraryPage>(url, { isEmpty: data => !data.folders.length && !data.items.length && !data.articles.length });
</script>

<template>
  <div class="flex flex-col gap-6">
    <SearchBox />
    <UTabs
      v-model="tab"
      :items="tabs"
      :content="false"
      variant="link"
    />
    <HuvelaRegion
      :query="page"
      :empty="{ icon: 'i-lucide-library', title: t(`${key}.empty`), description: t(`${key}.empty_description`) }"
    >
      <template #default="{ data }">
        <nav
          v-if="data.path.length"
          :aria-label="t(`${key}.folders`)"
          class="flex flex-wrap items-center gap-3"
        >
          <NuxtLink
            to="/huvela/library"
            class="inline-flex min-h-16 items-center text-primary"
          >{{ t(`${key}.folders`) }}</NuxtLink>
          <NuxtLink
            v-for="folder in data.path"
            :key="folder.id"
            :to="{ path: '/huvela/library', query: { folder: folder.id } }"
            class="inline-flex min-h-16 items-center text-primary"
          >
            {{ folder.name }}
          </NuxtLink>
        </nav>
        <ul
          v-if="data.folders.length || data.items.length"
          class="divide-y divide-default"
          role="list"
        >
          <li
            v-for="folder in data.folders"
            :key="folder.id"
          >
            <NuxtLink
              :to="{ path: '/huvela/library', query: { folder: folder.id } }"
              class="flex min-h-16 items-center gap-3 px-3 py-2 focus-visible:ring-2 focus-visible:ring-primary"
            >
              <UIcon
                name="i-lucide-folder"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 wrap-break-word">{{ folder.name }}</span>
              <span class="text-muted">{{ t(`${key}.count`, { count: folder.count }) }}</span>
            </NuxtLink>
          </li>
          <li
            v-for="item in data.items"
            :key="item.id"
          >
            <NuxtLink
              :to="`/huvela/library/${item.id}`"
              class="flex min-h-16 flex-col justify-center gap-1 px-3 py-2 focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span>{{ item.title }}</span>
              <span
                v-if="item.summary"
                class="text-sm text-muted"
              >{{ item.summary }}</span>
            </NuxtLink>
          </li>
        </ul>
        <ul
          v-if="data.articles.length"
          class="divide-y divide-default"
          role="list"
        >
          <li
            v-for="article in data.articles"
            :id="article.key"
            :key="article.key"
          >
            <NuxtLink
              :to="article.href"
              class="flex min-h-16 flex-col justify-center gap-1 px-3 py-2 focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span>{{ article.title }}</span>
              <span class="text-sm text-muted">{{ article.summary }}</span>
            </NuxtLink>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </div>
</template>
