<script setup lang="ts">
/**
 * The run's Payroll Findings: computed live while the run is open or in review, the stored snapshot
 * once approved. Blocking ones first; each says whether it can be waived; a waiver needs a reason
 * and someone who did not prepare the revision (the server refuses otherwise). A finding about
 * someone outside the viewer's access shows no person.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import ReasonForm from '../runs/ReasonForm.vue';
import { PAYROLL_API, useRunFindings } from '../runs/queries';
import type { FindingRow, RunDetail } from '../runs/types';

const props = defineProps<{ run: RunDetail }>();
const emit = defineEmits<{ changed: [] }>();
const { t } = useI18n();
const dates = useTimeFormat();
const session = useImansSession();
const findings = useRunFindings(() => props.run.id);
const waiving = ref<FindingRow | null>(null);
const waiveOpen = ref(false);
const waive = useHuvelaCommand<{ runId: string; findingKey: string; reason: string }, unknown>('POST', () => `${PAYROLL_API}/runs/${props.run.id}/waivers`);
const canWaive = computed(() => session.can('huvela.payroll.waive') && props.run.state === 'open');

function startWaiver(finding: FindingRow) {
  waiving.value = finding;
  waiveOpen.value = true;
}

async function submitWaiver(reason: string): Promise<string | null> {
  if (!waiving.value) return null;
  const done = await waive.run({ runId: props.run.id, findingKey: waiving.value.key, reason });
  if (!done) return waive.message ?? '';
  await findings.refresh();
  emit('changed');
  return null;
}

const color = (finding: FindingRow) => (finding.blocking ? 'error' : finding.severity === 'block' ? 'warning' : 'neutral');
const params = (finding: FindingRow) => Object.fromEntries(Object.entries(finding.params).map(([key, value]) => [key, key === 'cutOff' ? dates.date(String(value)) : value]));
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.payroll.findings.title')"
      :description="t('huvela.payroll.findings.description')"
    />
    <HuvelaRegion
      :query="findings"
      :empty="{ icon: 'i-lucide-list-checks', title: t('huvela.payroll.findings.empty_title'), description: t('huvela.payroll.findings.empty_description') }"
    >
      <template #default="{ data }">
        <p class="text-sm text-muted">
          {{ data.basis === 'frozen' ? t('huvela.payroll.findings.frozen') : t('huvela.payroll.findings.live') }}
          {{ t('huvela.payroll.findings.counts', { blocking: data.blocking, warnings: data.warnings }) }}
        </p>
        <p
          v-if="data.findings.length === 0"
          class="text-sm"
        >
          {{ t('huvela.payroll.findings.none') }}
        </p>
        <ul class="flex flex-col gap-2">
          <li
            v-for="finding in data.findings"
            :key="finding.key"
          >
            <UCard>
              <div class="flex flex-col gap-2 @3xl:flex-row @3xl:items-center @3xl:justify-between">
                <div class="flex flex-col gap-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <UBadge
                      variant="subtle"
                      :color="color(finding)"
                      :label="finding.blocking ? t('huvela.payroll.findings.blocking') : finding.waiver ? t('huvela.payroll.findings.waived') : t(`huvela.payroll.findings.severity.${finding.severity}`)"
                    />
                    <span class="font-medium">{{ t(finding.labelKey, params(finding)) }}</span>
                  </div>
                  <span
                    v-if="finding.personName"
                    class="text-sm text-muted"
                  >{{ finding.personName }}</span>
                  <span
                    v-else-if="finding.restricted"
                    class="text-sm text-muted"
                  >{{ t('huvela.payroll.findings.restricted') }}</span>
                  <span
                    v-if="!finding.waivable"
                    class="text-sm text-muted"
                  >{{ t('huvela.payroll.findings.never_waivable') }}</span>
                  <span
                    v-if="finding.waiver"
                    class="text-sm text-muted"
                  >{{ t('huvela.payroll.findings.waived_on', { date: dates.instant(finding.waiver.at) }) }}</span>
                </div>
                <UButton
                  v-if="canWaive && finding.waivable && !finding.waiver"
                  color="neutral"
                  variant="outline"
                  :label="t('huvela.payroll.findings.waive')"
                  @click="startWaiver(finding)"
                />
              </div>
            </UCard>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <ReasonForm
      v-model:open="waiveOpen"
      :title="t('huvela.payroll.findings.waive_title')"
      :intro="t('huvela.payroll.findings.waive_intro')"
      :label="t('huvela.payroll.fields.reason')"
      :submit-label="t('huvela.payroll.findings.waive')"
      :submit="submitWaiver"
    />
  </section>
</template>
