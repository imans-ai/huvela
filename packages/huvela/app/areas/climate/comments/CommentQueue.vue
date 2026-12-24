<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { localized } from '../surveys/model';
import { CLIMATE_API } from '../surveys/queries';
import CommentSheet from './CommentSheet.vue';
import type { Queue, ReviewItem } from './model';

const props = defineProps<{ roundId: string }>();
const { t, locale } = useI18n();
const queue = useHuvelaQuery<Queue>(() => `${CLIMATE_API}/rounds/${props.roundId}/comments`);
const term = ref('');
const open = ref(false);
const selected = ref<ReviewItem | null>(null);
const visible = computed(() => {
  const value = term.value.trim().toLocaleLowerCase(locale.value);
  return (queue.data?.items ?? []).filter(item => !value || [item.original, item.rendition, ...item.tags].some(text => text?.toLocaleLowerCase(locale.value).includes(value)));
});

function choose(item: ReviewItem) {
  selected.value = item;
  open.value = true;
}
</script>

<template>
  <HuvelaRegion :query="queue">
    <template #default="{ data }">
      <div class="flex flex-col gap-5">
        <ImansSectionHeader
          :title="t('huvela.climateComments.queue')"
          :description="t('huvela.climateComments.withheldCount', { count: data.withheld }, data.withheld)"
          :level="2"
        />
        <UAlert
          v-if="data.originalsExpired"
          color="neutral"
          :description="t('huvela.climateComments.expired')"
        />
        <section
          v-if="data.topics"
          class="flex flex-col gap-2"
        >
          <ImansSectionHeader
            :title="t('huvela.climate.listening.topic_distribution')"
            :level="3"
          />
          <p v-if="data.topics.length === 0">
            {{ t('huvela.climate.listening.topics_hidden') }}
          </p>
          <ul v-else>
            <li
              v-for="topic in data.topics"
              :key="topic.value"
            >
              {{ t(`huvela.climate.listening.topics.${topic.value}`) }} · {{ topic.percent }}%
            </li>
          </ul>
        </section>
        <UFormField :label="t('huvela.climateComments.search')">
          <UInput
            v-model="term"
            icon="i-lucide-search"
            class="w-full"
          />
        </UFormField>
        <ImansEmptyState
          v-if="!visible.length"
          icon="i-lucide-message-square"
          :heading-level="3"
          :title="t('huvela.climateComments.empty')"
        />
        <template
          v-for="question in data.questions"
          :key="question.item"
        >
          <section
            v-if="visible.some(item => item.item === question.item)"
            class="flex flex-col gap-3"
          >
            <ImansSectionHeader
              :title="localized(question.label, locale)"
              :level="3"
            />
            <ul class="divide-y divide-default">
              <li
                v-for="item in visible.filter(entry => entry.item === question.item)"
                :key="item.ref"
                class="flex flex-col items-start gap-2 py-3 @3xl:flex-row @3xl:items-center"
              >
                <p class="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere">
                  {{ item.original ?? item.rendition ?? t('huvela.climateComments.expired') }}
                </p>
                <UBadge
                  color="neutral"
                  variant="subtle"
                  :label="t(`huvela.climateComments.status.${item.status}`)"
                />
                <UButton
                  color="neutral"
                  variant="outline"
                  :label="t('huvela.climateComments.review')"
                  @click="choose(item)"
                />
              </li>
            </ul>
          </section>
        </template>
        <CommentSheet
          v-if="selected"
          v-model:open="open"
          :round-id="roundId"
          :item="selected"
          :themes="data.themeOptions"
          @saved="queue.refresh"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
