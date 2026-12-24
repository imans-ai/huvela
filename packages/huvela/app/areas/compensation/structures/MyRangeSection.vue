<script setup lang="ts">
/**
 * Compensation's section of For me › My pay (the page is the `pay` area's, which mounts this
 * section through its frame): for each of my current relationships, my Job and my range where its
 * structure shares ranges with the person, or why not. Never my pay itself, which the page shows. A
 * phone section: rows, no tables.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import RangeShownBlock from './RangeShownBlock.vue';
import { useMyRange } from './queries';

const { t } = useI18n();
const range = useMyRange();
</script>

<template>
  <section>
    <ImansSectionHeader
      :title="t('huvela.compensation.me.title')"
      :description="t('huvela.compensation.me.description')"
      :level="2"
    />
    <HuvelaRegion
      :query="range"
      :empty="{ icon: 'i-lucide-ruler', title: t('huvela.compensation.me.empty.title'), description: t('huvela.compensation.me.empty.description') }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col gap-4">
          <li
            v-for="row in data.rows"
            :key="row.relationshipId"
            class="flex flex-col gap-3 rounded-md border border-default p-4"
          >
            <span class="font-medium text-highlighted">{{ row.jobTitle ?? t('huvela.compensation.me.no_job') }}</span>
            <RangeShownBlock :range="row.range" />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </section>
</template>
