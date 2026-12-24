<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { localized } from '../surveys/model';
import { CLIMATE_API } from '../surveys/queries';
import type { Published } from './model';

const props = defineProps<{ roundId: string }>();
const { t, locale } = useI18n();
const published = useHuvelaQuery<Published>(() => `${CLIMATE_API}/rounds/${props.roundId}/released-comments`);
</script>

<template>
  <section
    v-if="published.status !== 'no-access'"
    class="flex flex-col gap-4 print:hidden"
  >
    <ImansSectionHeader
      :title="t('huvela.climateComments.releasedTitle')"
      :level="2"
    />
    <HuvelaRegion :query="published">
      <template #default="{ data }">
        <div class="flex flex-col gap-3">
          <p class="text-muted">
            {{ t('huvela.climateComments.withheldCount', { count: data.withheld }, data.withheld) }}
          </p>
          <div
            v-if="data.themes.length"
            class="flex flex-wrap gap-2"
          >
            <UBadge
              v-for="entry in data.themes"
              :key="entry.theme"
              color="neutral"
              variant="subtle"
              :label="t('huvela.climateComments.themeCount', { theme: t(`huvela.climateComments.theme.${entry.theme}`), count: entry.count })"
            />
          </div>
          <p
            v-if="!data.items.length"
            class="text-muted"
          >
            {{ t('huvela.climateComments.noReleases') }}
          </p>
          <template
            v-for="question in data.questions"
            :key="question.item"
          >
            <div
              v-if="data.items.some(item => item.item === question.item)"
              class="flex flex-col gap-2"
            >
              <ImansSectionHeader
                :title="localized(question.label, locale)"
                :level="3"
              />
              <ul class="divide-y divide-default">
                <li
                  v-for="item in data.items.filter(entry => entry.item === question.item)"
                  :key="item.ref"
                  class="whitespace-pre-wrap wrap-anywhere py-2"
                >
                  {{ item.text }}
                </li>
              </ul>
            </div>
          </template>
        </div>
      </template>
    </HuvelaRegion>
  </section>
</template>
