<script setup lang="ts">
/**
 * For me › My competencies, phone-first: for each of my relationships in force, what my job expects
 * against what was assessed, with the source of each level; a direct assessment by my manager shows
 * its note, and I may answer it once. Below, my Observations (I may declare one; it carries no
 * level) and the competencies I marked myself a Reference Person on, which I confirm again after a
 * year or remove. Large rows, no tables.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand } from '../../../kernel/screens';
import CompetencyPicker from '../CompetencyPicker.vue';
import CompetencyStanding from '../CompetencyStanding.vue';
import { type StandingEntry, localized } from '../model';
import { useCompetencyLibrary } from '../queries';
import AssessmentResponseForm from './AssessmentResponseForm.vue';
import DeclareObservationForm from './DeclareObservationForm.vue';
import ObservationList from './ObservationList.vue';
import type { ReferenceLabel } from './model';
import { BASE, useMyCompetencies } from './queries';

const { t, locale } = useI18n();
const format = useImansFormat();
const toast = useToast();
const confirm = useImansConfirm();
const mine = useMyCompetencies();
const library = useCompetencyLibrary();

const declaring = ref(false);
const responding = ref<StandingEntry | null>(null);
const responseOpen = ref(false);
const referenceCompetencyId = ref('');

const referable = computed(() => (library.data?.competencies ?? []).filter(row => row.current.kind === 'knowledge' || row.current.kind === 'skill'));
const labelled = computed(() => (mine.data?.observations.references ?? []).map(row => row.competencyId));

function respond(entry: StandingEntry) {
  responding.value = entry;
  responseOpen.value = true;
}

const reference = useHuvelaCommand<{ competencyId: string; reference: boolean }, ReferenceLabel | null>('POST', `${BASE}/reference-people`);

async function setReference(competencyId: string, value: boolean) {
  await reference.run({ competencyId, reference: value });
  if (reference.failure) {
    toast.add({ title: reference.message ?? '', color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  referenceCompetencyId.value = '';
  toast.add({ title: t(value ? 'huvela.competencies.reference.saved' : 'huvela.competencies.reference.removed'), color: 'success', icon: 'i-lucide-check' });
  await mine.refresh();
}

async function removeReference(label: ReferenceLabel) {
  const name = localized(label.name, locale.value);
  const confirmed = await confirm({ title: t('huvela.competencies.reference.remove_title', { name }), confirmLabel: t('huvela.competencies.reference.remove') });
  if (confirmed) await setReference(label.competencyId, false);
}
</script>

<template>
  <HuvelaRegion
    :query="mine"
    :empty="{ icon: 'i-lucide-puzzle', title: t('huvela.competencies.mine.empty.title'), description: t('huvela.competencies.mine.empty.description') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-8">
        <section
          v-for="relationship in data.relationships"
          :key="relationship.relationshipId"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader
            :title="data.relationships.length > 1 ? relationship.legalEntityName : t('huvela.competencies.mine.standing')"
            :level="2"
          />
          <CompetencyStanding
            :standing="relationship.standing"
            respondable
            @respond="respond"
          />
        </section>

        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t('huvela.competencies.mine.observations')"
            :level="2"
          >
            <template #actions>
              <UButton
                :label="t('huvela.competencies.declare.action')"
                icon="i-lucide-plus"
                @click="declaring = true"
              />
            </template>
          </ImansSectionHeader>
          <ObservationList
            :observations="data.observations.observations"
            :hidden="data.observations.hidden"
          />
        </section>

        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t('huvela.competencies.reference.title')"
            :description="t('huvela.competencies.reference.description')"
            :level="2"
          />
          <ul
            v-if="data.observations.references.length > 0"
            class="flex flex-col gap-2"
          >
            <li
              v-for="label in data.observations.references"
              :key="label.competencyId"
              class="flex min-h-16 flex-wrap items-center justify-between gap-3 rounded-md border border-default p-3"
            >
              <div class="flex flex-col gap-1">
                <span class="font-medium text-highlighted">{{ localized(label.name, locale) }}</span>
                <span class="text-xs text-muted">
                  {{ label.stale ? t('huvela.competencies.reference.stale', { date: format.date(label.confirmedOn) }) : t('huvela.competencies.reference.since', { date: format.date(label.since) }) }}
                </span>
              </div>
              <div class="flex flex-wrap gap-2">
                <UButton
                  v-if="label.stale"
                  :label="t('huvela.competencies.reference.confirm')"
                  icon="i-lucide-check"
                  color="neutral"
                  variant="outline"
                  :loading="reference.pending"
                  @click="setReference(label.competencyId, true)"
                />
                <UButton
                  :label="t('huvela.competencies.reference.remove')"
                  icon="i-lucide-x"
                  color="neutral"
                  variant="outline"
                  :loading="reference.pending"
                  @click="removeReference(label)"
                />
              </div>
            </li>
          </ul>
          <div class="flex flex-col gap-2 @3xl:flex-row @3xl:items-end">
            <CompetencyPicker
              v-model="referenceCompetencyId"
              name="referenceCompetencyId"
              :label="t('huvela.competencies.reference.pick')"
              :competencies="referable"
              :exclude="labelled"
              class="@3xl:flex-1"
            />
            <UButton
              :label="t('huvela.competencies.reference.set')"
              icon="i-lucide-star"
              :disabled="!referenceCompetencyId"
              :loading="reference.pending"
              @click="setReference(referenceCompetencyId, true)"
            />
          </div>
        </section>
      </div>
      <DeclareObservationForm
        v-model:open="declaring"
        @saved="mine.refresh()"
      />
      <AssessmentResponseForm
        v-if="responding?.assessed"
        v-model:open="responseOpen"
        :assessment-id="responding.assessed.id"
        :competency-name="localized(responding.name, locale)"
        @saved="mine.refresh()"
      />
    </template>
  </HuvelaRegion>
</template>
