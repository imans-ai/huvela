<script setup lang="ts">
/**
 * The Competencies tab of the Person Record: for each relationship of the Person the viewer may
 * see, the Competency Standing (expected against assessed, per competency, each level with its
 * source: a released review result or a direct assessment) on today's date, and a comparison with
 * another Job's profile; then the Person's Competency Observations, which carry no level. Direct
 * assessments are recorded from the team matrix. Props as every Record tab.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../kernel/screens';
import type { PersonRecord } from '../people';
import CompetencyStanding from './CompetencyStanding.vue';
import JobComparison from './observations/JobComparison.vue';
import ObservationList from './observations/ObservationList.vue';
import { usePersonObservations } from './observations/queries';
import { usePersonStanding } from './queries';

const props = defineProps<{ record: PersonRecord }>();
defineEmits<{ changed: [] }>();

const { t } = useI18n();
const personId = computed(() => props.record.person.id);
const standing = usePersonStanding(personId);
const observed = usePersonObservations(personId);
</script>

<template>
  <div class="flex flex-col gap-8">
    <HuvelaRegion
      :query="standing"
      :empty="{ icon: 'i-lucide-puzzle', title: t('huvela.competencies.tab.empty.title'), description: t('huvela.competencies.tab.empty.description') }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <section
            v-for="relationship in data.relationships"
            :key="relationship.relationshipId"
            class="flex flex-col gap-3"
          >
            <ImansSectionHeader
              v-if="data.relationships.length > 1"
              :title="relationship.legalEntityName"
              :level="3"
            />
            <CompetencyStanding :standing="relationship.standing" />
            <UCollapsible>
              <UButton
                :label="t('huvela.competencies.comparison.title')"
                icon="i-lucide-git-compare"
                color="neutral"
                variant="outline"
                trailing-icon="i-lucide-chevron-down"
              />
              <template #content>
                <div class="pt-3">
                  <JobComparison :relationship-id="relationship.relationshipId" />
                </div>
              </template>
            </UCollapsible>
          </section>
        </div>
      </template>
    </HuvelaRegion>
    <section class="flex flex-col gap-3">
      <ImansSectionHeader
        :title="t('huvela.competencies.observations.title')"
        :level="3"
      />
      <HuvelaRegion
        :query="observed"
        :empty="{ icon: 'i-lucide-eye', title: t('huvela.competencies.observations.empty.title'), description: t('huvela.competencies.observations.empty.description') }"
      >
        <template #default="{ data }">
          <ObservationList
            :observations="data.observations"
            :hidden="data.hidden"
          />
        </template>
      </HuvelaRegion>
    </section>
  </div>
</template>
