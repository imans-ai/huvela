<script setup lang="ts">
/**
 * One Movement (`/huvela/people/movements/[id]`): who and what, from when, its state; before and
 * after per fact group; while a draft, what blocks it; the country review (warnings, Acceptances
 * and documents it requires, deadlines); its Documents and the person's Acceptances; its Approval
 * Case, near the top as a compact stage track that links to the case page; the Movement it corrects
 * or the Corrections of it.
 *
 * Before and after name each field and read its values in words (units, Jobs and people by name).
 * While a draft, who would decide it if it were sent now; once approved, an Acceptance the country
 * requires that nobody could ask for want of a document is said, with what HR does about it.
 *
 * Actions as the server allows them: revise and send a draft, withdraw one that is not applied,
 * cancel an applied one whose date is still ahead, correct an applied past one.
 */
import { computed, ref, watch } from 'vue';
import {
  MovementActionForm, type MovementFormMode, MovementForm, MovementRouteTrack, MOVEMENT_STATE_COLORS, type PreviewCopy, entryText, fieldName, useMovement, useSubmitMovement,
} from '../../../../areas/people';
import { CaseTrack } from '../../../../kernel/approvals';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.people.nav.movements', to: '/huvela/people/movements' }, { labelKey: 'huvela.people.breadcrumbs.movement', dynamic: true }],
  permission: 'huvela.movements.manage',
});

const { t } = useI18n();
const format = useTimeFormat();
const route = useRoute();
const { setBreadcrumbTitle } = useImansBreadcrumbs();
const id = computed(() => String(route.params.id));
const movement = useMovement(id);
const submit = useSubmitMovement(id);
const submitError = ref<string | null>(null);

const typeLabel = computed(() => {
  const data = movement.data;
  if (!data) return '';
  const type = t(`huvela.people.movements_engine.types.${data.type}`);
  return data.correctsMovementId ? t('huvela.people.movements_engine.correction_of', { type }) : type;
});

watch(() => movement.data, (data) => {
  if (data) setBreadcrumbTitle(`${data.personName} · ${typeLabel.value}`);
}, { immediate: true });

const formOpen = ref(false);
const formMode = ref<MovementFormMode | null>(null);
const actionOpen = ref(false);
const action = ref<'withdraw' | 'cancel'>('withdraw');

function openForm(kind: 'revise' | 'correct') {
  const data = movement.data;
  if (!data) return;
  formMode.value = { kind, movement: data };
  formOpen.value = true;
}

function openAction(next: 'withdraw' | 'cancel') {
  action.value = next;
  actionOpen.value = true;
}

async function onSubmit() {
  const data = movement.data;
  if (!data) return;
  submitError.value = null;
  const done = await submit.run({}, { expectedVersion: data.version });
  if (!done) {
    submitError.value = submit.message ?? null;
    return;
  }
  await movement.refresh();
}

async function changed() {
  await movement.refresh();
}

const copy: PreviewCopy = { t, date: (date: string) => format.date(date) };
const acceptanceLabel = (state: string) => t(`huvela.people.movements_engine.acceptance_states.${state}`);
</script>

<template>
  <ImansPage
    id="huvela-people-movements-id"
    width="wide"
    :title="movement.data ? `${movement.data.personName} · ${typeLabel}` : undefined"
  >
    <HuvelaRegion :query="movement">
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <ImansSectionHeader
            :title="typeLabel"
            :description="t('huvela.people.movements_engine.page.effective', { date: format.date(data.effectiveDate), entity: data.legalEntityName })"
          >
            <template #actions>
              <div class="flex flex-wrap items-center gap-2">
                <UBadge
                  :label="t(`huvela.people.movements_engine.states.${data.state}`)"
                  :color="MOVEMENT_STATE_COLORS[data.state]"
                  variant="subtle"
                />
                <UButton
                  v-if="data.actions.revise"
                  :label="t('huvela.people.movements_engine.page.revise')"
                  color="neutral"
                  variant="outline"
                  @click="openForm('revise')"
                />
                <UButton
                  v-if="data.actions.submit"
                  :label="t('huvela.people.movements_engine.form.submit')"
                  icon="i-lucide-send"
                  :disabled="data.findings.some((item) => item.severity === 'error')"
                  :loading="submit.pending"
                  @click="onSubmit"
                />
                <UButton
                  v-if="data.actions.correct"
                  :label="t('huvela.people.movements_engine.page.correct')"
                  color="neutral"
                  variant="outline"
                  @click="openForm('correct')"
                />
                <UButton
                  v-if="data.actions.cancel"
                  :label="t('huvela.people.movements_engine.actions.cancel_title')"
                  color="error"
                  variant="outline"
                  @click="openAction('cancel')"
                />
                <UButton
                  v-if="data.actions.withdraw"
                  :label="t('huvela.people.movements_engine.actions.withdraw_title')"
                  color="neutral"
                  variant="ghost"
                  @click="openAction('withdraw')"
                />
              </div>
            </template>
          </ImansSectionHeader>
          <ImansFormError :message="submitError" />

          <section
            v-if="data.approvalCaseId"
            class="flex flex-col gap-2"
            :aria-label="t('huvela.people.movements_engine.page.approval_route')"
          >
            <h2 class="font-medium text-highlighted">
              {{ t('huvela.people.movements_engine.page.approval_route') }}
            </h2>
            <CaseTrack :case-id="data.approvalCaseId" />
          </section>
          <section
            v-else-if="data.approvers && data.approvers.stages.length > 0"
            class="flex flex-col gap-2"
            :aria-label="t('huvela.people.movements_engine.page.would_decide')"
          >
            <h2 class="font-medium text-highlighted">
              {{ t('huvela.people.movements_engine.page.would_decide') }}
            </h2>
            <MovementRouteTrack :route="data.approvers" />
          </section>

          <UAlert
            v-if="data.unaskedAcceptances.length > 0"
            color="warning"
            variant="subtle"
            icon="i-lucide-file-warning"
            :title="t('huvela.people.movements_engine.page.unasked_title')"
            :description="t('huvela.people.movements_engine.page.unasked_description', { names: data.unaskedAcceptances.map((item) => t(item.labelKey)).join(', ') })"
          />

          <div
            v-if="data.state === 'stale' || data.retroactive || data.recordsOnly"
            class="flex flex-col gap-1 rounded-md border border-default p-4 text-sm"
            role="status"
          >
            <p v-if="data.state === 'stale'">
              {{ t('huvela.people.movements_engine.page.stale') }}
            </p>
            <p v-if="data.retroactive">
              {{ t('huvela.people.movements_engine.form.retroactive') }}
            </p>
            <p v-if="data.recordsOnly">
              {{ t('huvela.people.movements_engine.review.records_only') }}
            </p>
          </div>

          <section
            v-if="data.findings.length > 0"
            class="flex flex-col gap-2"
            :aria-label="t('huvela.people.movements_engine.page.findings')"
          >
            <h2 class="font-medium text-highlighted">
              {{ t('huvela.people.movements_engine.page.findings') }}
            </h2>
            <ul class="flex list-disc flex-col gap-1 ps-5 text-sm">
              <li
                v-for="(finding, index) in data.findings"
                :key="index"
                :class="finding.severity === 'error' ? 'text-error' : 'text-warning'"
              >
                {{ t(finding.labelKey, { ...finding.params }) }}
              </li>
            </ul>
          </section>

          <section
            class="flex flex-col gap-3"
            :aria-label="t('huvela.people.movements_engine.page.changes')"
          >
            <h2 class="font-medium text-highlighted">
              {{ t('huvela.people.movements_engine.page.changes') }}
            </h2>
            <p
              v-if="data.groupsView.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.people.movements_engine.page.no_changes') }}
            </p>
            <div
              v-for="group in data.groupsView"
              :key="group.code"
              class="rounded-md border border-default p-4"
            >
              <h3 class="pb-2 font-medium">
                {{ t(group.labelKey) }}
              </h3>
              <dl class="grid grid-cols-1 gap-2 text-sm @3xl:grid-cols-3">
                <template
                  v-for="entry in group.preview"
                  :key="entry.field"
                >
                  <dt class="text-muted">
                    {{ fieldName(entry, t) }}
                  </dt>
                  <dd>{{ t('huvela.people.movements_engine.page.before', { value: entryText(entry, 'before', copy) }) }}</dd>
                  <dd class="font-medium">
                    {{ t('huvela.people.movements_engine.page.after', { value: entryText(entry, 'after', copy) }) }}
                  </dd>
                </template>
              </dl>
            </div>
          </section>

          <section
            v-if="data.review"
            class="flex flex-col gap-2"
            :aria-label="t('huvela.people.movements_engine.form.review')"
          >
            <h2 class="font-medium text-highlighted">
              {{ t('huvela.people.movements_engine.form.review') }}
            </h2>
            <p
              v-if="data.review.warnings.length === 0 && data.review.acceptances.length === 0 && data.review.documents.length === 0 && data.review.deadlines.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.people.movements_engine.review.nothing') }}
            </p>
            <ul class="flex flex-col gap-1 text-sm">
              <li
                v-for="item in data.review.warnings"
                :key="`w${item.code}`"
                class="text-warning"
              >
                {{ t(item.labelKey, { ...item.params }) }}
              </li>
              <li
                v-for="item in data.review.acceptances"
                :key="`a${item.code}`"
              >
                {{ t('huvela.people.movements_engine.review.acceptance', { name: t(item.labelKey) }) }}
              </li>
              <li
                v-for="item in data.review.documents"
                :key="`d${item.type}`"
              >
                {{ t('huvela.people.movements_engine.review.document', { name: t(item.labelKey) }) }}
              </li>
              <li
                v-for="item in data.review.deadlines"
                :key="`l${item.code}`"
              >
                {{ t('huvela.people.movements_engine.review.deadline', { name: t(item.labelKey), date: format.date(item.due) }) }}
              </li>
            </ul>
          </section>

          <section
            class="flex flex-col gap-2"
            :aria-label="t('huvela.people.movements_engine.page.documents')"
          >
            <h2 class="font-medium text-highlighted">
              {{ t('huvela.people.movements_engine.page.documents') }}
            </h2>
            <p
              v-if="data.documents.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.people.movements_engine.page.no_documents') }}
            </p>
            <ul class="flex flex-col gap-1 text-sm">
              <li
                v-for="document in data.documents"
                :key="document.id"
              >
                {{ document.title ?? t('huvela.people.movements_engine.page.untitled_document') }}
              </li>
            </ul>
            <ul
              v-if="data.acceptances.length > 0"
              class="flex flex-col gap-1 text-sm"
            >
              <li
                v-for="item in data.acceptances"
                :key="item.requestId"
              >
                {{ item.acceptedAt ? t('huvela.people.movements_engine.page.accepted_on', { date: format.instant(item.acceptedAt) }) : acceptanceLabel(item.state) }}
              </li>
            </ul>
          </section>

          <section
            class="flex flex-col gap-2 text-sm"
            :aria-label="t('huvela.people.movements_engine.page.trail')"
          >
            <h2 class="font-medium text-highlighted">
              {{ t('huvela.people.movements_engine.page.trail') }}
            </h2>
            <ULink
              v-if="data.approvalCaseId"
              :to="`/huvela/approvals/${data.approvalCaseId}`"
              class="text-primary"
            >
              {{ t('huvela.people.movements_engine.page.approval_case') }}
            </ULink>
            <ULink
              v-if="data.correctsMovementId"
              :to="`/huvela/people/movements/${data.correctsMovementId}`"
              class="text-primary"
            >
              {{ t('huvela.people.movements_engine.page.corrected_movement') }}
            </ULink>
            <ULink
              v-for="correction in data.corrections"
              :key="correction.id"
              :to="`/huvela/people/movements/${correction.id}`"
              class="text-primary"
            >
              {{ t('huvela.people.movements_engine.page.correction_link', { state: t(`huvela.people.movements_engine.states.${correction.state}`) }) }}
            </ULink>
            <p class="text-muted">
              {{ t('huvela.people.movements_engine.page.created', { date: format.instant(data.createdAt) }) }}
            </p>
          </section>
        </div>
      </template>
    </HuvelaRegion>
    <MovementForm
      v-if="formMode"
      v-model:open="formOpen"
      :mode="formMode"
      @saved="changed"
    />
    <MovementActionForm
      v-model:open="actionOpen"
      :movement="movement.data ?? null"
      :action="action"
      @saved="changed"
    />
  </ImansPage>
</template>
