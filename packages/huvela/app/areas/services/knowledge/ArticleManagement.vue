<script setup lang="ts">
import { HuvelaRegion } from '../../../kernel/screens';
import { KEY, useArticleReview, useManage } from './queries';

const { t } = useI18n();
const route = useRoute();
const review = useArticleReview();
const after = ref<string>();
const articles = useManage(() => ({ after: after.value, limit: 20 }));
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-wrap gap-2">
      <UButton
        to="/huvela/services/articles/new"
        :label="t(`${KEY}.new`)"
        icon="i-lucide-plus"
      />
      <UButton
        :to="route.query.review ? '/huvela/services/articles' : '/huvela/services/articles?review=1'"
        variant="outline"
        :label="t(`${KEY}.${route.query.review ? 'title' : 'review'}`)"
      />
    </div>
    <HuvelaRegion
      v-if="route.query.review"
      :query="review"
      :empty="{ title: t(`${KEY}.no_review`) }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="item in data"
            :key="`${item.key}:${item.locale}:${item.reason}`"
            class="flex min-h-16 flex-col justify-center gap-1 py-2"
          >
            <NuxtLink
              :to="{ path: `/huvela/services/articles/${item.key}`, query: { locale: item.locale } }"
              :lang="item.locale"
              class="font-medium hover:underline"
            >
              {{ item.title }}
            </NuxtLink>
            <span class="text-sm text-muted">{{ t(`${KEY}.reasons.${item.reason}`) }}</span>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <HuvelaRegion
      v-else
      :query="articles"
      :empty="{ title: t(`${KEY}.empty`) }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="item in data"
            :key="item.key"
            class="flex min-h-16 flex-col justify-center gap-1 py-2"
          >
            <NuxtLink
              :to="`/huvela/services/articles/${item.key}`"
              :lang="item.editions[0]?.locale"
              class="font-medium hover:underline"
            >
              {{ item.editions[0]?.title || item.key }}
            </NuxtLink>
            <span class="text-sm text-muted">{{ t(`${KEY}.states.${item.retired ? 'retired' : item.editions[0]?.state ?? 'draft'}`) }}</span>
          </li>
        </ul>
        <div class="flex flex-wrap gap-2">
          <UButton
            v-if="after"
            variant="outline"
            :label="t(`${KEY}.first_page`)"
            @click="after = undefined"
          />
          <UButton
            v-if="data.length === 20"
            variant="outline"
            :label="t(`${KEY}.next_page`)"
            @click="after = data.at(-1)?.key"
          />
        </div>
      </template>
    </HuvelaRegion>
  </div>
</template>
