<script setup lang="ts">
/**
 * The leave panel of an absence ("Pages and navigation": the absence detail shows segments and
 * treatment, Formalities, documents...): what this group knows about it. The pack's open points,
 * the employer-paid days a linked spell already used (never the link itself, unless the reader
 * holds clinical access), the certificates, the Benefit Case and its next step, Return Cases, the
 * parental facts, the protections, and for a clinical reviewer the clinical record. Embedded by the
 * absence page of the absences group and by the leaves page.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import BenefitStepForm from './BenefitStepForm.vue';
import ClinicalSection from './ClinicalSection.vue';
import ProtectionList from './ProtectionList.vue';
import ReturnCaseForm from './ReturnCaseForm.vue';
import { useLeaveDetail } from './queries';
import { type ReturnCase, benefitColor, benefitNextStates, certificateColor, returnCheckDisplay } from './types';

const props = defineProps<{ absenceId: string }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const KEY = 'huvela.time_off.leaves';
const detail = useLeaveDetail(() => props.absenceId);
const stepOpen = ref(false);
const returnOpen = ref(false);
const editingReturn = ref<ReturnCase | null>(null);

const date = (value: string | null) => (value ? format.date(value) : t(`${KEY}.none`));
const benefit = computed(() => detail.data?.benefitCase ?? null);

function openReturn(returnCase: ReturnCase | null) {
  editingReturn.value = returnCase;
  returnOpen.value = true;
}

async function changed() {
  await detail.refresh();
  emit('changed');
}
</script>

<template>
  <HuvelaRegion :query="detail">
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <UAlert
          v-for="issue in data.issues"
          :key="issue.code"
          :color="issue.level === 'error' ? 'error' : 'warning'"
          variant="subtle"
          icon="i-lucide-triangle-alert"
          :title="t(issue.messageKey, { ...issue.params })"
        />
        <p
          v-if="data.employerPaidDaysUsed > 0"
          class="text-default"
        >
          {{ t(`${KEY}.employer_days_used`, data.employerPaidDaysUsed) }}
        </p>
        <UAlert
          v-if="data.returnCheck"
          :color="returnCheckDisplay(data.returnCheck.fitness).color"
          :icon="returnCheckDisplay(data.returnCheck.fitness).icon"
          variant="subtle"
          :title="t(`${KEY}.return_check.${data.returnCheck.fitness}`)"
          :description="data.returnCheck.examRequired ? t(`${KEY}.return_exam_required`) : undefined"
        />

        <section
          v-if="data.certificates.length > 0"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader
            :title="t(`${KEY}.certificates`, data.certificates.length)"
            :level="3"
          />
          <ul class="flex flex-col gap-2">
            <li
              v-for="certificate in data.certificates"
              :key="certificate.id"
              class="flex flex-col gap-1 rounded-md border border-default p-3"
            >
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-highlighted">{{ t(`${KEY}.received_on`, { date: format.instant(certificate.receivedAt) }) }}</span>
                <UBadge
                  :label="t(`${KEY}.certificate_states.${certificate.reviewState}`)"
                  :color="certificateColor(certificate.reviewState)"
                  variant="subtle"
                />
              </div>
              <span
                v-if="certificate.periodFrom"
                class="text-sm text-muted"
              >{{ t(`${KEY}.certificate_period`, { from: date(certificate.periodFrom), to: date(certificate.periodTo) }) }}</span>
              <NuxtLink
                v-if="data.canReview"
                to="/huvela/time-off/certificates"
                class="text-sm text-primary hover:underline"
              >
                {{ t(`${KEY}.review_in_queue`) }}
              </NuxtLink>
            </li>
          </ul>
        </section>

        <section
          v-if="benefit"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader
            :title="t(`${KEY}.benefit.title`)"
            :level="3"
          >
            <template
              v-if="data.canManage && benefitNextStates(benefit.state).length > 0"
              #actions
            >
              <UButton
                :label="t(`${KEY}.benefit.record_step`)"
                icon="i-lucide-file-check"
                @click="stepOpen = true"
              />
            </template>
          </ImansSectionHeader>
          <div class="flex flex-wrap items-center gap-2">
            <UBadge
              :label="t(`${KEY}.benefit_states.${benefit.state}`)"
              :color="benefitColor(benefit.state)"
              variant="subtle"
            />
            <span class="text-sm text-muted">{{ t(`${KEY}.benefit.due_from`, { date: date(benefit.dueFrom) }) }}</span>
          </div>
          <dl class="grid grid-cols-1 gap-2 @3xl:grid-cols-2">
            <div v-if="benefit.protocol">
              <dt class="text-sm text-muted">
                {{ t(`${KEY}.benefit.protocol`) }}
              </dt>
              <dd class="text-highlighted">
                {{ benefit.protocol }}
              </dd>
            </div>
            <div v-if="benefit.requestedOn">
              <dt class="text-sm text-muted">
                {{ t(`${KEY}.benefit.requested_on`) }}
              </dt>
              <dd class="text-highlighted">
                {{ date(benefit.requestedOn) }}
              </dd>
            </div>
            <div v-if="benefit.decidedOn">
              <dt class="text-sm text-muted">
                {{ t(`${KEY}.benefit.decided_on`) }}
              </dt>
              <dd class="text-highlighted">
                {{ date(benefit.decidedOn) }}
              </dd>
            </div>
            <div v-if="benefit.grantedFrom">
              <dt class="text-sm text-muted">
                {{ t(`${KEY}.benefit.granted_from`) }}
              </dt>
              <dd class="text-highlighted">
                {{ date(benefit.grantedFrom) }}
              </dd>
            </div>
            <div v-if="benefit.ceasedOn">
              <dt class="text-sm text-muted">
                {{ t(`${KEY}.benefit.ceased_on`) }}
              </dt>
              <dd class="text-highlighted">
                {{ date(benefit.ceasedOn) }}
              </dd>
            </div>
            <div v-if="benefit.denialOutcome">
              <dt class="text-sm text-muted">
                {{ t(`${KEY}.benefit.denial_outcome`) }}
              </dt>
              <dd class="text-highlighted">
                {{ t(`${KEY}.benefit.outcomes.${benefit.denialOutcome}`) }}
              </dd>
            </div>
          </dl>
          <BenefitStepForm
            v-model:open="stepOpen"
            :benefit-case="benefit"
            @saved="changed"
          />
        </section>

        <section
          v-if="data.returnCases.length > 0 || (data.canManage && benefit && (benefit.state === 'ceased' || benefit.state === 'denied'))"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader
            :title="t(`${KEY}.return_case.title`)"
            :level="3"
          >
            <template
              v-if="data.canManage"
              #actions
            >
              <UButton
                :label="t(`${KEY}.return_case.open_title`)"
                color="neutral"
                variant="outline"
                @click="openReturn(null)"
              />
            </template>
          </ImansSectionHeader>
          <ul class="flex flex-col gap-2">
            <li
              v-for="item in data.returnCases"
              :key="item.id"
              class="flex flex-wrap items-center justify-between gap-2 rounded-md border border-default p-3"
            >
              <div class="flex flex-col gap-1">
                <span class="text-highlighted">{{ t(`${KEY}.return_states.${item.state}`) }} · {{ t(`${KEY}.return_case.fitness.${item.fitness}`) }}</span>
                <span class="text-sm text-muted">{{ t(`${KEY}.return_case.opened_on`, { date: date(item.openedOn) }) }}</span>
              </div>
              <UButton
                v-if="data.canManage && item.state !== 'returned' && item.state !== 'legal_decision'"
                :label="t(`${KEY}.return_case.update_title`)"
                color="neutral"
                variant="outline"
                @click="openReturn(item)"
              />
            </li>
          </ul>
          <ReturnCaseForm
            v-model:open="returnOpen"
            :absence-id="data.absenceId"
            :return-case="editingReturn"
            @saved="changed"
          />
        </section>

        <section
          v-if="data.parental"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader
            :title="t(`${KEY}.parental.title`)"
            :level="3"
          />
          <p class="text-default">
            {{ t(`${KEY}.parental.summary`, { event: t(`${KEY}.parental.events.${data.parental.event}`), days: data.parental.statutoryDays }) }}
          </p>
          <p
            v-if="data.parental.extensionDays > 0"
            class="text-default"
          >
            {{ t(`${KEY}.parental.extension`, data.parental.extensionDays) }}
          </p>
          <span
            v-for="issue in data.parental.issues"
            :key="issue.code"
            class="text-sm text-warning"
          >{{ t(issue.messageKey, { ...issue.params }) }}</span>
        </section>

        <section
          v-if="data.protections.length > 0"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader
            :title="t(`${KEY}.protection.title`)"
            :level="3"
          />
          <ProtectionList
            :protections="data.protections"
            :can-manage="data.canManage"
            @changed="changed"
          />
        </section>

        <ClinicalSection
          v-if="data.clinical"
          :absence-id="data.absenceId"
          :clinical="data.clinical"
          @changed="changed"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
