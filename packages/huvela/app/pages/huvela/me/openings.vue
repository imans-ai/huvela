<script setup lang="ts">
import { CareersList, Referrals } from '../../../areas/recruiting';
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.recruiting.nav.my_openings' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const applications = useHuvelaQuery<{ id: string; openingTitle: string; status: string }[]>('/api/huvela/ui/recruiting/candidacies/mine', { isEmpty: rows => rows.length === 0 });
</script>

<template>
  <ImansPage
    id="huvela-me-openings"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-door-open"
        :title="t('huvela.recruiting.nav.my_openings')"
        description=""
      />
    </template>
    <CareersList @applied="applications.refresh()" />
    <section class="flex flex-col gap-3">
      <h2>{{ t('huvela.recruiting.publication.my_applications') }}</h2>
      <HuvelaRegion
        :query="applications"
        :empty="{ icon: 'i-lucide-file-text', title: t('huvela.recruiting.publication.no_applications') }"
      >
        <template #default="{ data }">
          <ul class="divide-y divide-default">
            <li
              v-for="row in data"
              :key="row.id"
              class="flex min-h-16 flex-wrap items-center gap-3"
            >
              <span>{{ row.openingTitle }}</span>
              <UBadge :label="t(`huvela.recruiting.publication.own_status.${row.status}`)" />
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </section>
    <Referrals />
  </ImansPage>
</template>
