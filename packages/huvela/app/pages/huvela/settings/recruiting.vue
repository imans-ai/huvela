<script setup lang="ts">
/**
 * Recruiting settings (`/huvela/settings/recruiting`): whether a requisition needs approval, the
 * Pipeline Templates an Opening copies its stages from, the close reasons with their outcome
 * and class, and the Interview Kits. Plain lists with slideover forms.
 */
import { computed, ref } from 'vue';
import {
  CloseReasonForm, type CloseReason, InterviewKits, PipelineTemplateForm, type PipelineTemplate, reasonName, useConfigurationCommands, useRecruitingConfiguration,
} from '../../../areas/recruiting';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.recruiting.nav.settings' }],
  permission: 'huvela.recruiting.configure',
});

const { t } = useI18n();
const toast = useToast();
const configuration = useRecruitingConfiguration();
const { saveSettings } = useConfigurationCommands();
const templateOpen = ref(false);
const editedTemplate = ref<PipelineTemplate | null>(null);
const reasonOpen = ref(false);
const editedReason = ref<CloseReason | null>(null);

const approvalItems = computed(() => [
  { value: 'required', label: t('huvela.recruiting.configuration.settings.approval_required') },
  { value: 'not_required', label: t('huvela.recruiting.configuration.settings.approval_not_required') },
]);
const k = (key: string) => `huvela.recruiting.selection_support.${key}`;
const visibilityItems = computed(() => ['immediate', 'sourcing', 'application', 'screening', 'assessment', 'interview', 'decision', 'offer'].map(value => ({ value, label: value === 'immediate' ? t(k('immediate')) : t(`huvela.recruiting.configuration.stage_kinds.${value}`) })));
const capacityItems = computed(() => ['off', 'warn', 'require'].map(value => ({ value, label: t(k(value)) })));

async function changeApproval(value: string) {
  const current = configuration.data?.settings;
  if (!current || value === current.requisitionApproval) return;
  await changeSettings({ requisitionApproval: value });
}

async function changeSettings(change: { requisitionApproval?: string; planEnforcement?: string; confidentialByDefault?: boolean; identityHiddenUntil?: string | null }) {
  const current = configuration.data?.settings;
  if (!current) return;
  const saved = await saveSettings.run({ requisitionApproval: current.requisitionApproval, ...change }, { expectedVersion: current.version });
  if (!saved) {
    toast.add({ title: saveSettings.message ?? '', color: 'error' });
    return;
  }
  toast.add({ title: t('huvela.recruiting.configuration.settings.saved'), color: 'success' });
  await configuration.refresh();
}

function editTemplate(template: PipelineTemplate | null) {
  editedTemplate.value = template;
  templateOpen.value = true;
}

function editReason(reason: CloseReason | null) {
  editedReason.value = reason;
  reasonOpen.value = true;
}
</script>

<template>
  <ImansPage
    id="huvela-settings-recruiting"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-user-search"
        :title="t('huvela.recruiting.nav.settings')"
        :description="t('huvela.recruiting.configuration.settings.description')"
      />
    </template>
    <HuvelaRegion :query="configuration">
      <template #default="{ data }">
        <div class="flex flex-col gap-8">
          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t('huvela.recruiting.configuration.settings.approval_title')"
              :description="t('huvela.recruiting.configuration.settings.approval_description')"
            />
            <URadioGroup
              :model-value="data.settings.requisitionApproval"
              :items="approvalItems"
              :disabled="saveSettings.pending"
              @update:model-value="changeApproval(String($event))"
            />
          </section>

          <section class="flex flex-col gap-3">
            <ImansSectionHeader :title="t(k('opening_defaults'))" />
            <UCheckbox
              :label="t(k('confidential_default'))"
              :model-value="data.settings.confidentialByDefault"
              :disabled="saveSettings.pending"
              @update:model-value="changeSettings({ confidentialByDefault: $event === true })"
            />
            <UFormField :label="t(k('reveal_identity'))">
              <USelect
                :items="visibilityItems"
                :model-value="data.settings.identityHiddenUntil ?? 'immediate'"
                :disabled="saveSettings.pending"
                @update:model-value="changeSettings({ identityHiddenUntil: $event === 'immediate' ? null : String($event) })"
              />
            </UFormField>
            <UFormField :label="t(k('capacity'))">
              <URadioGroup
                :items="capacityItems"
                :model-value="data.settings.planEnforcement"
                :disabled="saveSettings.pending"
                @update:model-value="changeSettings({ planEnforcement: String($event) })"
              />
            </UFormField>
          </section>

          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t('huvela.recruiting.configuration.templates.title')"
              :description="t('huvela.recruiting.configuration.templates.description')"
            >
              <template #actions>
                <UButton
                  icon="i-lucide-plus"
                  :label="t('huvela.recruiting.configuration.templates.add')"
                  @click="editTemplate(null)"
                />
              </template>
            </ImansSectionHeader>
            <ImansEmptyState
              v-if="data.templates.length === 0"
              icon="i-lucide-workflow"
              :heading-level="3"
              :title="t('huvela.recruiting.configuration.templates.empty_title')"
              :description="t('huvela.recruiting.configuration.templates.empty_description')"
            />
            <ul
              v-else
              class="flex flex-col divide-y divide-default"
            >
              <li
                v-for="template in data.templates"
                :key="template.id"
              >
                <button
                  type="button"
                  class="flex min-h-16 w-full flex-col items-start gap-1 py-3 text-left"
                  @click="editTemplate(template)"
                >
                  <span class="flex items-center gap-2 font-medium text-highlighted">
                    {{ template.name }}
                    <UBadge
                      v-if="!template.active"
                      color="neutral"
                      variant="subtle"
                      :label="t('huvela.recruiting.configuration.templates.inactive')"
                    />
                  </span>
                  <span class="text-sm text-muted">{{ template.stages.map((stage) => stage.name).join(' → ') }}</span>
                </button>
              </li>
            </ul>
          </section>

          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t('huvela.recruiting.configuration.reasons.title')"
              :description="t('huvela.recruiting.configuration.reasons.description')"
            >
              <template #actions>
                <UButton
                  icon="i-lucide-plus"
                  color="neutral"
                  variant="outline"
                  :label="t('huvela.recruiting.configuration.reasons.add')"
                  @click="editReason(null)"
                />
              </template>
            </ImansSectionHeader>
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="reason in data.closeReasons"
                :key="reason.id"
              >
                <button
                  type="button"
                  class="flex min-h-16 w-full flex-col items-start gap-1 py-3 text-left"
                  @click="editReason(reason)"
                >
                  <span class="flex items-center gap-2 font-medium text-highlighted">
                    {{ reasonName(reason, t) }}
                    <UBadge
                      v-if="!reason.active"
                      color="neutral"
                      variant="subtle"
                      :label="t('huvela.recruiting.configuration.reasons.inactive')"
                    />
                  </span>
                  <span class="text-sm text-muted">{{ t(`huvela.recruiting.configuration.outcomes.${reason.outcome}`) }} · {{ t(`huvela.recruiting.configuration.reason_classes.${reason.reasonClass}`) }}</span>
                </button>
              </li>
            </ul>
          </section>
        </div>
      </template>
    </HuvelaRegion>
    <InterviewKits />
    <PipelineTemplateForm
      v-model:open="templateOpen"
      :template="editedTemplate"
      @saved="configuration.refresh()"
    />
    <CloseReasonForm
      v-model:open="reasonOpen"
      :reason="editedReason"
      @saved="configuration.refresh()"
    />
  </ImansPage>
</template>
