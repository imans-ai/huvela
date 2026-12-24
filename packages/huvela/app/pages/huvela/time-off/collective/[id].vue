<script setup lang="ts">
/**
 * One Collective Absence (`/huvela/time-off/collective/[id]`): its scope, type and periods; the
 * Country Pack's issues at their levels; each member, as a preview of what would happen until it is
 * applied (nothing is written before) and as what happened after; the Formalities of the whole (the
 * communications to the authority and the unions, the posting), each recorded or waived here. HR
 * holding `huvela.time_off.program` edits a draft, sends it to its route, applies it once approved
 * and cancels it before it starts. On a phone the sections stack and the members are one block per
 * person.
 */
import { computed, ref } from 'vue';
import { z } from 'zod';
import {
  COLLECTIVE_STATE_COLOR, CollectiveForm, CollectiveMembers, CompleteFormalityForm, type CollectiveDetail, type CollectiveIssue, type Formality, calendarDays,
  formalityTitleKey, timingColor, typeName, useApplyCollective, useCancelCollective, useCollectiveAbsence, useSubmitCollective,
} from '../../../../areas/time-off';
import { CaseTrack } from '../../../../kernel/approvals';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.administration' },
    { labelKey: 'huvela.time_off_collective.page.title', to: '/huvela/time-off/collective' },
    { labelKey: 'huvela.time_off_collective.detail.breadcrumb' },
  ],
  permission: 'huvela.time_off.view',
});

const { t, locale } = useI18n();
const route = useRoute();
const toast = useToast();
const format = useTimeFormat();
const session = useImansSession();
const KEY = 'huvela.time_off_collective';
const id = computed(() => String(route.params.id ?? ''));
const detail = useCollectiveAbsence(id);
const submit = useSubmitCollective(id);
const apply = useApplyCollective(id);
const cancel = useCancelCollective(id);
const canManage = computed(() => session.can('huvela.time_off.manage'));

const editOpen = ref(false);
const cancelOpen = ref(false);
const cancelForm = useImansForm(z.object({ reason: z.string().trim().min(1).max(500) }), { reason: '' });
const formality = ref<Formality | null>(null);
const formalityMode = ref<'complete' | 'waive'>('complete');
const formalityOpen = ref(false);

const LEVEL_COLOR = { error: 'error', exception: 'warning', warning: 'warning', needs_review: 'info' } as const;

const typeLabel = (data: CollectiveDetail) => typeName({ code: data.typeCode, labelKey: data.typeLabelKey, labels: data.typeLabels }, locale.value, key => t(key));
const scopeLabel = (data: CollectiveDetail) => (data.scopeKind === 'legal_entity'
  ? t(`${KEY}.scopes.legal_entity`)
  : t(`${KEY}.detail.scope_${data.scopeKind}`, { names: data.scope.map(item => item.name ?? t(`${KEY}.scope_unknown`)).join(', ') }));
const issueText = (data: CollectiveDetail, issue: CollectiveIssue) => t(`huvela.pack.${data.pack ?? 'generic'}.time_off.collective.issues.${issue.code}`, issue.params);

async function report<R>(result: R | undefined, message: string | undefined, copy: string, params: Record<string, number> = {}) {
  toast.add(result ? { title: t(copy, params), color: 'success', icon: 'i-lucide-check' } : { title: message ?? t('huvela.errors.internal'), color: 'error', icon: 'i-lucide-circle-alert' });
  if (result) await detail.refresh();
}

async function onSubmit() {
  if (!detail.data) return;
  await report(await submit.run({}, { expectedVersion: detail.data.version }), submit.message, `${KEY}.detail.submitted`);
}

async function onApply() {
  if (!detail.data) return;
  const result = await apply.run({}, { expectedVersion: detail.data.version });
  await report(result, apply.message, `${KEY}.detail.applied`, result ? { included: result.included, excluded: result.excluded, failed: result.failed } : {});
}

function openCancel() {
  cancelForm.reset({ reason: '' });
  cancelOpen.value = true;
}

async function onCancel() {
  if (!detail.data) return;
  cancelForm.formError.value = null;
  const result = await cancel.run({ reason: cancelForm.state.reason.trim() }, { expectedVersion: detail.data.version });
  if (!result) {
    cancelForm.formError.value = cancel.message ?? null;
    return;
  }
  cancelForm.markSaved();
  cancelOpen.value = false;
  await report(result, undefined, `${KEY}.detail.cancelled`);
}

function act(item: Formality, mode: 'complete' | 'waive') {
  formality.value = item;
  formalityMode.value = mode;
  formalityOpen.value = true;
}
</script>

<template>
  <ImansPage
    id="huvela-time-off-collective-detail"
    width="medium"
  >
    <HuvelaRegion :query="detail">
      <template #default="{ data }">
        <div class="@container flex flex-col gap-6">
          <ImansPageIntro
            icon="i-lucide-factory"
            :title="data.name"
            :description="typeLabel(data)"
          />
          <div class="flex flex-wrap items-center gap-2">
            <UBadge
              :label="t(`${KEY}.states.${data.state}`)"
              :color="COLLECTIVE_STATE_COLOR[data.state]"
              variant="subtle"
            />
            <UBadge
              v-if="data.recordsOnly"
              :label="t(`${KEY}.detail.records_only`)"
              color="neutral"
              variant="subtle"
            />
          </div>

          <section class="flex flex-col gap-2">
            <ImansSectionHeader
              :title="t(`${KEY}.detail.what`)"
              :heading-level="2"
            />
            <p>{{ scopeLabel(data) }}</p>
            <ul class="flex flex-col gap-1">
              <li
                v-for="(item, index) in data.periods"
                :key="index"
              >
                {{ t(`${KEY}.detail.period`, { number: index + 1, from: format.date(item.startsOn), to: format.date(item.endsOn) }) }}
              </li>
            </ul>
            <p class="text-sm text-muted">
              {{ t(`${KEY}.page.days`, { days: calendarDays(data.periods) }, calendarDays(data.periods)) }}
            </p>
            <p
              v-if="data.note"
              class="whitespace-pre-line text-default"
            >
              {{ data.note }}
            </p>
            <p
              v-if="data.recordsOnly"
              class="text-sm text-muted"
            >
              {{ t(`${KEY}.detail.records_only_help`) }}
            </p>
            <p
              v-if="data.cancelReason"
              class="text-sm text-muted"
            >
              {{ t(`${KEY}.detail.cancel_reason_shown`, { reason: data.cancelReason }) }}
            </p>
          </section>

          <CaseTrack
            v-if="data.approvalCaseId"
            :case-id="data.approvalCaseId"
          />

          <section
            v-if="data.issues.length > 0 || data.staleDataset"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader
              :title="t(`${KEY}.detail.issues`)"
              :heading-level="2"
            />
            <p
              v-if="data.staleDataset"
              class="text-warning"
            >
              {{ t(`${KEY}.detail.stale_dataset`, { until: format.date(data.staleDataset.coverageUntil) }) }}
            </p>
            <ul class="flex flex-col gap-2">
              <li
                v-for="(issue, index) in data.issues"
                :key="index"
                class="flex flex-col gap-1 rounded-md border border-default p-3"
              >
                <UBadge
                  class="self-start"
                  :label="t(`${KEY}.levels.${issue.level}`)"
                  :color="LEVEL_COLOR[issue.level]"
                  variant="subtle"
                />
                <span>{{ issueText(data, issue) }}</span>
                <span class="text-sm text-muted">{{ issue.reference }}</span>
              </li>
            </ul>
          </section>

          <section class="flex flex-col gap-2">
            <ImansSectionHeader
              :title="t(`${KEY}.members.title`)"
              :heading-level="2"
            />
            <CollectiveMembers
              :members="data.members"
              :hidden="data.hiddenMembers"
              :preview="data.preview"
            />
          </section>

          <section
            v-if="data.formalities.length > 0"
            class="flex flex-col gap-2"
          >
            <ImansSectionHeader
              :title="t(`${KEY}.detail.formalities`)"
              :heading-level="2"
            />
            <ul class="flex flex-col gap-2">
              <li
                v-for="item in data.formalities"
                :key="item.id"
                class="flex flex-col gap-2 rounded-md border border-default p-3"
              >
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-medium text-highlighted">{{ t(formalityTitleKey(item)) }}</span>
                  <UBadge
                    :label="t(`huvela.time_off.formalities.timings.${item.timing}`)"
                    :color="timingColor(item.timing)"
                    variant="subtle"
                  />
                </div>
                <span
                  v-if="item.dueOn"
                  class="text-sm text-muted"
                >{{ t('huvela.time_off.formalities.due_on', { date: format.date(item.dueOn) }) }}</span>
                <div
                  v-if="canManage && (item.state === 'open' || item.state === 'needs_rework')"
                  class="flex flex-wrap gap-2"
                >
                  <UButton
                    color="neutral"
                    variant="outline"
                    :label="t('huvela.time_off.formalities.record_locally')"
                    @click="act(item, 'complete')"
                  />
                  <UButton
                    color="neutral"
                    variant="ghost"
                    :label="t('huvela.time_off.formalities.waive')"
                    @click="act(item, 'waive')"
                  />
                </div>
              </li>
            </ul>
          </section>

          <section
            v-if="data.can.edit || data.can.submit || data.can.apply || data.can.cancel"
            class="flex flex-wrap gap-3"
            :aria-label="t(`${KEY}.detail.actions`)"
          >
            <UButton
              v-if="data.can.edit"
              :label="t(`${KEY}.actions.edit`)"
              icon="i-lucide-pencil"
              color="neutral"
              variant="outline"
              @click="editOpen = true"
            />
            <UButton
              v-if="data.can.submit"
              :label="t(`${KEY}.actions.submit`)"
              icon="i-lucide-send"
              color="primary"
              :loading="submit.pending"
              @click="onSubmit"
            />
            <UButton
              v-if="data.can.apply"
              :label="t(`${KEY}.actions.apply`)"
              icon="i-lucide-check"
              color="primary"
              :loading="apply.pending"
              @click="onApply"
            />
            <UButton
              v-if="data.can.cancel"
              :label="t(`${KEY}.actions.cancel`)"
              icon="i-lucide-x"
              color="error"
              variant="outline"
              @click="openCancel"
            />
          </section>
          <p
            v-if="data.can.apply"
            class="text-sm text-muted"
          >
            {{ t(`${KEY}.detail.apply_help`) }}
          </p>
        </div>

        <CollectiveForm
          v-if="data.can.edit"
          v-model:open="editOpen"
          :collective="data"
          @saved="detail.refresh()"
        />
        <ImansFormSlideover
          v-model:open="cancelOpen"
          :title="t(`${KEY}.detail.cancel_title`)"
          :form-id="cancelForm.id"
          :submit-label="t(`${KEY}.actions.cancel`)"
          :loading="cancel.pending"
          :dirty="cancelForm.isDirty.value"
        >
          <template #intro>
            {{ t(`${KEY}.detail.cancel_intro`) }}
          </template>
          <UForm
            :id="cancelForm.id"
            :ref="cancelForm.id"
            :schema="cancelForm.schema"
            :state="cancelForm.state"
            class="flex flex-col gap-4"
            @submit="onCancel"
          >
            <UFormField
              name="reason"
              :label="t(`${KEY}.detail.cancel_reason`)"
              required
            >
              <UTextarea
                v-model="cancelForm.state.reason"
                class="w-full"
                :rows="3"
              />
            </UFormField>
            <ImansFormError :message="cancelForm.formError.value" />
          </UForm>
        </ImansFormSlideover>
        <CompleteFormalityForm
          v-if="formality"
          v-model:open="formalityOpen"
          :formality="formality"
          :mode="formalityMode"
          @saved="detail.refresh()"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
