<script setup lang="ts">
import { AssessmentWorkflow, psychosocialCopy as key, useAssessment } from '../../../../areas/safety';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.safety.nav.overview', to: '/huvela/safety' }, { labelKey: 'huvela.safety.nav.psychosocial', to: '/huvela/safety/psychosocial' }, { labelKey: 'huvela.safety.breadcrumbs.assessment' }],
  permission: 'huvela.safety.psychosocial_manage',
});

const { t, te, n } = useI18n();
const route = useRoute();
const query = useAssessment(() => String(route.params.id));
const factorName = (factor: string) => te(`${key}.factors.${factor}`) ? t(`${key}.factors.${factor}`) : factor;
const percent = (value: number) => n(value / 100, { style: 'percent' });
</script>

<template>
  <ImansPage
    id="huvela-safety-psychosocial-id"
    width="full"
  >
    <HuvelaRegion :query="query">
      <template #default="{ data }">
        <div class="grid gap-6">
          <div>
            <h2 class="text-lg font-semibold">
              {{ data.title }}
            </h2>
            <p>{{ t(`${key}.states.${data.state}`) }} · {{ t(`${key}.methods.${data.method}`) }}</p>
            <p v-if="data.instrumentTitle">
              {{ data.instrumentTitle }}
            </p>
          </div>
          <AssessmentWorkflow
            :row="data"
            @saved="query.refresh()"
          />
          <section v-if="data.groups.length">
            <h3 class="font-semibold">
              {{ t(`${key}.groups`) }}
            </h3>
            <p v-if="data.minimum !== null">
              {{ t(`${key}.minimum`, { count: data.minimum }) }}
            </p>
            <ul class="mt-3 grid gap-3">
              <li
                v-for="(group, index) in data.groups"
                :key="group.id"
                class="rounded-lg border border-default p-3"
              >
                <p class="font-medium">
                  {{ group.label || t(`${key}.group`, { index: index + 1 }) }}
                </p>
                <template
                  v-for="result in data.results.filter((item) => item.groupId === group.id)"
                  :key="result.groupId"
                >
                  <p v-if="!result.participation">
                    {{ t(`${key}.suppressed`) }}
                  </p>
                  <p v-else-if="'percent' in result.participation">
                    {{ t(`${key}.participation`, { rate: percent(result.participation.percent) }) }}
                  </p>
                  <p v-else>
                    {{ t(`${key}.participationRange`, { from: percent(result.participation.from), to: percent(result.participation.to) }) }}
                  </p>
                  <ul v-if="Object.keys(result.factors).length">
                    <li
                      v-for="(bands, factor) in result.factors"
                      :key="factor"
                      class="mt-2"
                    >
                      {{ factorName(String(factor)) }}
                      <ul>
                        <li
                          v-for="band in bands"
                          :key="band.value"
                        >
                          {{ te(`${key}.bands.${band.value}`) ? t(`${key}.bands.${band.value}`) : band.value }} · {{ percent(band.percent) }}
                        </li>
                      </ul>
                    </li>
                  </ul>
                </template>
              </li>
            </ul>
          </section>
          <section v-if="data.evidence.length">
            <h3 class="font-semibold">
              {{ t(`${key}.evidence`) }}
            </h3>
            <ul>
              <li
                v-for="item in data.evidence"
                :key="item.id"
                class="break-all"
              >
                {{ t(`${key}.kinds.${item.kind}`) }} · {{ item.referenceId }} {{ item.referenceKey }}
              </li>
            </ul>
          </section>
          <section v-if="data.conclusions.length">
            <h3 class="font-semibold">
              {{ t(`${key}.actions.conclusions`) }}
            </h3>
            <ul class="grid gap-3">
              <li
                v-for="finding in data.conclusions"
                :key="finding.id"
              >
                <p>{{ factorName(finding.factor) }} · {{ finding.level }}</p>
                <p>{{ finding.basis }}</p>
                <p class="text-muted">
                  {{ finding.professional }}
                </p>
              </li>
            </ul>
          </section>
          <section v-if="data.summary">
            <h3 class="font-semibold">
              {{ t(`${key}.summary`) }}
            </h3>
            <p class="whitespace-pre-wrap">
              {{ data.summary.text }}
            </p>
          </section>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
