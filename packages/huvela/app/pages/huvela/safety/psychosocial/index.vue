<script setup lang="ts">
import { AssessmentForm, psychosocialCopy as key, useAssessments } from '../../../../areas/safety';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.psychosocial' }],
  permission: 'huvela.safety.psychosocial_manage',
});

const { t } = useI18n();
const list = useAssessments();
</script>

<template>
  <ImansPage
    id="huvela-safety-psychosocial"
    width="full"
  >
    <AssessmentForm @saved="list.refresh()" />
    <HuvelaRegion
      :query="list"
      :empty="{ icon: 'i-lucide-brain', title: t(`${key}.empty`), description: t(`${key}.emptyHelp`) }"
    >
      <template #default="{ data }">
        <ul class="grid gap-3">
          <li
            v-for="row in data"
            :key="row.id"
          >
            <NuxtLink
              class="flex min-h-16 flex-col justify-center rounded-lg border border-default p-3 hover:bg-elevated"
              :to="`/huvela/safety/psychosocial/${row.id}`"
            >
              <span>{{ row.title }}</span>
              <span class="text-muted">{{ t(`${key}.states.${row.state}`) }} · {{ t(`${key}.methods.${row.method}`) }}</span>
            </NuxtLink>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
