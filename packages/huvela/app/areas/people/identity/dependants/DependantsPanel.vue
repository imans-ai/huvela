<script setup lang="ts">
/**
 * The Dependants of one Person with their Designations, and the actions the viewer has on them:
 *
 * - `hr` (the Person Record's Dependants tab, for a holder of `huvela.people.manage`): add or change
 *   a Dependant, designate, end or cancel a Designation, dispose of a Dependant proposed for
 *   disposal (no Designation for 90 days).
 * - `self` ("For me › My record"): propose a Dependant or a Designation, send a returned proposal
 *   again or withdraw one still waiting.
 *
 * A list, not a table, so it reads the same on a phone. A minor is marked, a Designation shows
 * its validity, state and evidence, and the exclusive-purpose warning a save returned stays on
 * screen until dismissed.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, type HuvelaQuery } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import DependantActionForm from './DependantActionForm.vue';
import DependantForm from './DependantForm.vue';
import DesignationForm from './DesignationForm.vue';
import {
  type Dependant, type DependantAction, type Dependants, type DependantsMode, type Designation, type DesignationWarning, EVIDENCE_COLORS, STATE_COLORS,
  isWaiting, listedDesignations,
} from './types';

const props = defineProps<{
  mode: DependantsMode;
  query: HuvelaQuery<Dependants>;
  /** Whether the viewer may act (HR: `huvela.people.manage`; the person: always on their own record). */
  canAct: boolean;
}>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const today = new Date().toISOString().slice(0, 10);

const dependantOpen = ref(false);
const designationOpen = ref(false);
const actionOpen = ref(false);
const action = ref<DependantAction>('end');
const selectedDependant = ref<Dependant | null>(null);
const selectedDesignation = ref<Designation | null>(null);
const warnings = ref<readonly DesignationWarning[]>([]);

const data = computed(() => props.query.data);

function editDependant(dependant: Dependant | null) {
  selectedDependant.value = dependant;
  dependantOpen.value = true;
}

function editDesignation(dependant: Dependant, designation: Designation | null) {
  selectedDependant.value = dependant;
  selectedDesignation.value = designation;
  designationOpen.value = true;
}

function act(kind: DependantAction, dependant: Dependant | null, designation: Designation | null) {
  action.value = kind;
  selectedDependant.value = dependant;
  selectedDesignation.value = designation;
  actionOpen.value = true;
}

async function refreshed() {
  await props.query.refresh();
  emit('changed');
}

async function designationSaved(found: readonly DesignationWarning[]) {
  warnings.value = found;
  await refreshed();
}

const period = (designation: Designation) => (designation.validTo
  ? t('huvela.people.identity_dependants.designations.period', { from: format.date(designation.validFrom), to: format.date(designation.validTo) })
  : t('huvela.people.identity_dependants.designations.since', { from: format.date(designation.validFrom) }));

const evidenceLabel = (designation: Designation) => {
  if (!designation.evidenceDueOn) return t('huvela.people.identity_dependants.evidence.held');
  const key = designation.evidenceStatus === 'held' ? 'held_renewal' : designation.evidenceStatus;
  return t(`huvela.people.identity_dependants.evidence.${key}`, { date: format.date(designation.evidenceDueOn) });
};

const birth = (dependant: Dependant) => (dependant.birthDate ? format.date(dependant.birthDate) : t('huvela.people.identity_dependants.list.no_birth_date'));

const mayChangeDependant = (dependant: Dependant) => props.canAct && (props.mode === 'hr' ? dependant.state !== 'rejected' && dependant.state !== 'withdrawn' : dependant.state === 'returned');
const mayDesignate = (dependant: Dependant) => props.canAct && (data.value?.purposes.length ?? 0) > 0 && (props.mode === 'hr' ? dependant.state === 'active' : dependant.state !== 'rejected' && dependant.state !== 'withdrawn');

const empty = computed(() => ({
  icon: 'i-lucide-users-round',
  title: t('huvela.people.identity_dependants.list.empty.title'),
  description: props.mode === 'self'
    ? t('huvela.people.identity_dependants.list.empty.description_self')
    : props.canAct ? t('huvela.people.identity_dependants.list.empty.description') : t('huvela.people.identity_dependants.list.empty.description_view'),
  ...(props.canAct ? { actionLabel: props.mode === 'self' ? t('huvela.people.identity_dependants.list.propose') : t('huvela.people.identity_dependants.list.add') } : {}),
}));
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader
      :title="t('huvela.people.identity_dependants.list.title')"
      :description="mode === 'self' ? t('huvela.people.identity_dependants.list.description_self') : t('huvela.people.identity_dependants.list.description')"
    >
      <template
        v-if="canAct && data && data.items.length > 0"
        #actions
      >
        <UButton
          :label="mode === 'self' ? t('huvela.people.identity_dependants.list.propose') : t('huvela.people.identity_dependants.list.add')"
          icon="i-lucide-plus"
          color="neutral"
          variant="outline"
          @click="editDependant(null)"
        />
      </template>
    </ImansSectionHeader>
    <UAlert
      v-for="warning in warnings"
      :key="warning.code"
      color="warning"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      :title="t(warning.i18nKey, { count: warning.count }, warning.count)"
      close
      role="status"
      @update:open="warnings = []"
    />
    <HuvelaRegion
      :query="query"
      :empty="empty"
      @empty-action="editDependant(null)"
    >
      <template #default="{ data: view }">
        <ul class="flex flex-col">
          <li
            v-for="dependant in view.items"
            :key="dependant.id"
            class="flex flex-col gap-3 border-b border-default py-4 last:border-b-0"
          >
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="flex min-w-0 flex-col gap-1">
                <span class="font-medium text-highlighted">{{ dependant.name }}</span>
                <span class="text-sm text-muted">
                  {{ t(dependant.relationLabelKey) }} · {{ birth(dependant) }}
                </span>
                <div class="flex flex-wrap gap-2">
                  <UBadge
                    v-if="dependant.minor"
                    :label="t('huvela.people.identity_dependants.list.minor')"
                    color="neutral"
                    variant="outline"
                  />
                  <UBadge
                    v-if="dependant.state !== 'active'"
                    :label="t(`huvela.people.identity_dependants.states.${dependant.state}`)"
                    :color="STATE_COLORS[dependant.state]"
                    variant="subtle"
                  />
                  <UBadge
                    v-if="dependant.disposal.state === 'proposed'"
                    :label="t('huvela.people.identity_dependants.list.disposal_proposed')"
                    color="warning"
                    variant="subtle"
                  />
                </div>
              </div>
              <div
                v-if="canAct"
                class="flex flex-wrap gap-2"
              >
                <UButton
                  v-if="mayChangeDependant(dependant)"
                  :label="mode === 'self' ? t('huvela.people.identity_dependants.list.resend') : t('huvela.people.identity_dependants.list.edit')"
                  :aria-label="t('huvela.people.identity_dependants.list.edit_named', { name: dependant.name })"
                  color="neutral"
                  variant="outline"
                  @click="editDependant(dependant)"
                />
                <UButton
                  v-if="mayDesignate(dependant)"
                  :label="mode === 'self' ? t('huvela.people.identity_dependants.designations.propose') : t('huvela.people.identity_dependants.designations.add')"
                  :aria-label="t('huvela.people.identity_dependants.designations.add_named', { name: dependant.name })"
                  color="neutral"
                  variant="outline"
                  @click="editDesignation(dependant, null)"
                />
                <UButton
                  v-if="mode === 'self' && isWaiting(dependant.state)"
                  :label="t('huvela.people.identity_dependants.list.withdraw')"
                  :aria-label="t('huvela.people.identity_dependants.list.withdraw_named', { name: dependant.name })"
                  color="neutral"
                  variant="outline"
                  @click="act('withdraw_dependant', dependant, null)"
                />
                <UButton
                  v-if="mode === 'hr' && dependant.disposal.state === 'proposed'"
                  :label="t('huvela.people.identity_dependants.list.dispose')"
                  :aria-label="t('huvela.people.identity_dependants.list.dispose_named', { name: dependant.name })"
                  color="error"
                  variant="outline"
                  @click="act('dispose', dependant, null)"
                />
              </div>
            </div>
            <ul
              v-if="listedDesignations(dependant.designations).length > 0"
              class="flex flex-col gap-2 border-l-2 border-default pl-4"
              :aria-label="t('huvela.people.identity_dependants.designations.list_named', { name: dependant.name })"
            >
              <li
                v-for="designation in listedDesignations(dependant.designations)"
                :key="designation.id"
                class="flex flex-wrap items-start justify-between gap-3"
              >
                <div class="flex min-w-0 flex-col gap-1">
                  <span class="text-highlighted">{{ t(designation.purposeLabelKey) }}</span>
                  <span class="text-sm text-muted">{{ period(designation) }}</span>
                  <div class="flex flex-wrap gap-2">
                    <UBadge
                      :label="t(`huvela.people.identity_dependants.states.${designation.state}`)"
                      :color="STATE_COLORS[designation.state]"
                      variant="subtle"
                    />
                    <UBadge
                      v-if="designation.state === 'active' && designation.validity !== 'in_force'"
                      :label="t(`huvela.people.identity_dependants.validity.${designation.validity}`)"
                      color="neutral"
                      variant="outline"
                    />
                    <UBadge
                      v-if="designation.evidenceStatus !== 'none_owed'"
                      :label="evidenceLabel(designation)"
                      :color="EVIDENCE_COLORS[designation.evidenceStatus]"
                      variant="outline"
                    />
                  </div>
                </div>
                <div
                  v-if="canAct"
                  class="flex flex-wrap gap-2"
                >
                  <template v-if="mode === 'hr' && designation.state === 'active'">
                    <UButton
                      :label="t('huvela.people.identity_dependants.designations.edit')"
                      :aria-label="t('huvela.people.identity_dependants.designations.edit_named', { purpose: t(designation.purposeLabelKey) })"
                      color="neutral"
                      variant="outline"
                      @click="editDesignation(dependant, designation)"
                    />
                    <UButton
                      v-if="designation.validity !== 'ended'"
                      :label="t('huvela.people.identity_dependants.designations.end')"
                      :aria-label="t('huvela.people.identity_dependants.designations.end_named', { purpose: t(designation.purposeLabelKey) })"
                      color="neutral"
                      variant="outline"
                      @click="act('end', dependant, designation)"
                    />
                    <UButton
                      :label="t('huvela.people.identity_dependants.designations.cancel')"
                      :aria-label="t('huvela.people.identity_dependants.designations.cancel_named', { purpose: t(designation.purposeLabelKey) })"
                      color="neutral"
                      variant="outline"
                      @click="act('cancel', dependant, designation)"
                    />
                  </template>
                  <template v-if="mode === 'self' && isWaiting(designation.state)">
                    <UButton
                      v-if="designation.state === 'returned'"
                      :label="t('huvela.people.identity_dependants.list.resend')"
                      :aria-label="t('huvela.people.identity_dependants.designations.edit_named', { purpose: t(designation.purposeLabelKey) })"
                      color="neutral"
                      variant="outline"
                      @click="editDesignation(dependant, designation)"
                    />
                    <UButton
                      :label="t('huvela.people.identity_dependants.list.withdraw')"
                      :aria-label="t('huvela.people.identity_dependants.designations.withdraw_named', { purpose: t(designation.purposeLabelKey) })"
                      color="neutral"
                      variant="outline"
                      @click="act('withdraw_designation', dependant, designation)"
                    />
                  </template>
                </div>
              </li>
            </ul>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <DependantForm
      v-model:open="dependantOpen"
      :mode="mode"
      :person-id="data?.personId ?? ''"
      :relations="data?.relations ?? []"
      :dependant="selectedDependant"
      @saved="refreshed"
    />
    <DesignationForm
      v-model:open="designationOpen"
      :mode="mode"
      :dependant="selectedDependant"
      :purposes="data?.purposes ?? []"
      :scopes="data?.scopes ?? []"
      :designation="selectedDesignation"
      :today="today"
      @saved="designationSaved"
    />
    <DependantActionForm
      v-model:open="actionOpen"
      :action="action"
      :dependant="selectedDependant"
      :designation="selectedDesignation"
      :today="today"
      @saved="refreshed"
    />
  </section>
</template>
