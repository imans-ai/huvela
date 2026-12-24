<script setup lang="ts">
import { HuvelaRegion } from '../../../kernel/screens';
import { KEY, usePublished } from './queries';

const props = defineProps<{ serviceKey?: string; relationshipId?: string }>();
const { t, locale } = useI18n();
const after = ref<string>();
const limit = computed(() => props.serviceKey ? 5 : 20);
const articles = usePublished(() => ({ locale: locale.value, serviceKey: props.serviceKey, relationshipId: props.relationshipId, after: after.value, limit: limit.value }), !props.serviceKey);
</script>

<template>
  <HuvelaRegion
    :query="articles"
    :empty="serviceKey ? undefined : { title: t(`${KEY}.empty`) }"
  >
    <template #default="{ data }">
      <section
        v-if="data.length"
        class="flex flex-col gap-3"
      >
        <h2 class="font-heading text-lg font-medium">
          {{ t(`${KEY}.${serviceKey ? 'suggested' : 'title'}`) }}
        </h2>
        <ul class="divide-y divide-default">
          <li
            v-for="item in data"
            :key="item.key"
          >
            <NuxtLink
              :to="item.href"
              :lang="item.locale"
              class="flex min-h-16 flex-col justify-center gap-1 rounded-md py-2 hover:underline focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span class="font-medium">{{ item.title }}</span>
              <span class="text-sm text-muted">{{ item.summary }}</span>
            </NuxtLink>
          </li>
        </ul>
        <div
          v-if="!serviceKey"
          class="flex flex-wrap gap-2"
        >
          <UButton
            v-if="after"
            variant="outline"
            :label="t(`${KEY}.first_page`)"
            @click="after = undefined"
          />
          <UButton
            v-if="data.length === limit"
            variant="outline"
            :label="t(`${KEY}.next_page`)"
            @click="after = data.at(-1)?.key"
          />
        </div>
      </section>
    </template>
  </HuvelaRegion>
</template>
