<script setup lang="ts">
import { psychosocialCopy as key, useAssessments } from '../../../../../areas/safety';
import { HuvelaRegion } from '../../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'team',
  breadcrumb: [{ labelKey: 'huvela.safety.psychosocial.summaryPermission' }],
  permission: 'huvela.safety.psychosocial_summary',
});

const { t } = useI18n();
const list = useAssessments(true);
</script>

<template>
  <ImansPage
    id="huvela-psychosocial-summaries"
    width="medium"
  >
    <HuvelaRegion
      :query="list"
      :empty="{ icon: 'i-lucide-brain', title: t(`${key}.empty`), description: t(`${key}.summaryEmpty`) }"
    >
      <template #default="{ data }">
        <ul class="grid gap-3">
          <li
            v-for="row in data"
            :key="row.id"
          >
            <NuxtLink
              class="flex min-h-16 items-center rounded-lg border border-default p-3 hover:bg-elevated"
              :to="`/huvela/team/safety/psychosocial/${row.id}`"
            >
              {{ row.title }}
            </NuxtLink>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
