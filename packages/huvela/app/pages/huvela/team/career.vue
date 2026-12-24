<script setup lang="ts">
import { CareerConversations, MyPromotions, useTeamCareer } from '../../../areas/career';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.career.nav.team_career' }],
  permission: 'huvela.team.use',
});

const { t } = useI18n();
const relationshipId = ref<string>();
const query = useTeamCareer(relationshipId);
</script>

<template>
  <ImansPage
    id="huvela-team-career"
    width="full"
  >
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-users', title: t('huvela.career.team.noReports'), description: t('huvela.career.team.noReportsDescription') }"
    >
      <template #default="{ data }">
        <div
          v-if="data.selected"
          class="space-y-4"
        >
          <UFormField :label="t('huvela.career.team.report')">
            <USelect
              :model-value="data.selected.relationshipId"
              :items="data.reports.map(row => ({ value: row.relationshipId, label: row.name }))"
              @update:model-value="relationshipId = $event"
            />
          </UFormField>
          <UCard>
            <ImansSectionHeader :title="t('huvela.career.team.shared')" />
            <p
              v-if="!data.selected.shared"
              class="text-muted"
            >
              {{ t('huvela.career.team.nothingShared') }}
            </p>
            <dl
              v-else
              class="space-y-3"
            >
              <div v-if="data.selected.shared.aspiration">
                <dt class="text-sm text-muted">
                  {{ t('huvela.career.team.aspiration') }}
                </dt>
                <dd class="whitespace-pre-wrap">
                  {{ data.selected.shared.aspiration }}
                </dd>
              </div>
              <div v-if="data.selected.shared.interests?.length">
                <dt class="text-sm text-muted">
                  {{ t('huvela.career.team.interests') }}
                </dt>
                <dd
                  v-for="interest in data.selected.shared.interests"
                  :key="interest.id"
                >
                  {{ t(`huvela.career.team.interestKind.${interest.target.kind}`) }}
                  <template v-if="interest.target.kind === 'direction'">
                    · {{ interest.target.ref }}
                  </template>
                </dd>
              </div>
              <div v-if="data.selected.shared.mobility">
                <dt class="text-sm text-muted">
                  {{ t('huvela.career.team.relocation') }}
                </dt>
                <dd>{{ t(`huvela.career.team.preference.${data.selected.shared.mobility.relocation}`) }}</dd>
                <dt class="text-sm text-muted">
                  {{ t('huvela.career.team.opportunities') }}
                </dt>
                <dd>{{ t(`huvela.career.team.preference.${data.selected.shared.mobility.openToOpportunities}`) }}</dd>
              </div>
            </dl>
          </UCard>
          <UCard>
            <ImansSectionHeader :title="t('huvela.career.team.conversations')" />
            <CareerConversations
              :key="data.selected.relationshipId"
              :relationship-id="data.selected.relationshipId"
              :manager-id="data.selected.managerPersonId"
            />
          </UCard>
          <UCard>
            <ImansSectionHeader :title="t('huvela.career.team.nominations')" />
            <MyPromotions
              :key="data.selected.relationshipId"
              :relationship-id="data.selected.relationshipId"
              team
            />
          </UCard>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
