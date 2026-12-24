<script setup lang="ts">
import { z } from 'zod';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../kernel/screens';
import { useExternalParties } from '../people';
import MetricSettings from './MetricSettings.vue';
import CustodySettings from './CustodySettings.vue';

const { t } = useI18n();
const session = useImansSession();
const key = 'huvela.safety.settings';
const configureHealth = session.can('huvela.occupational_health.configure');
const clinics = configureHealth && session.can('huvela.people.manage') ? useExternalParties({ role: 'occupational_clinic', text: '', includeArchived: false }) : undefined;
const certificatePath = '/api/huvela/ui/occupational-health/certificate-settings';
const mode = z.enum(['designated_reviewers', 'health_professionals_only']);
const certificateSchema = z.object({ mode });
type CertificateSettings = { mode: z.infer<typeof mode>; version: number };
const certificates = configureHealth ? useHuvelaQuery<CertificateSettings>(certificatePath) : undefined;
const saveCertificate = useHuvelaCommand<z.infer<typeof certificateSchema>, CertificateSettings>('PATCH', certificatePath);
const certificateOpen = ref(false);
const certificateVersion = ref(0);
const certificateForm = reactive<z.infer<typeof certificateSchema>>({ mode: 'designated_reviewers' });
const certificateChoices = computed(() => mode.options.map(value => ({ value, label: t(`${key}.${value}`) })));
function editCertificate(data: CertificateSettings) {
  certificateVersion.value = data.version;
  certificateForm.mode = data.mode;
  certificateOpen.value = true;
}
async function submitCertificate() {
  if (!await saveCertificate.run(certificateForm, { expectedVersion: certificateVersion.value })) return;
  certificateOpen.value = false;
  await certificates?.refresh();
}
const settings = useHuvelaQuery<{ minimum: number; effectiveMinimum: number; canEdit: boolean }>('/api/huvela/ui/safety/settings');
const protocols = useHuvelaQuery<{ items: { id: string; procedure: string; months: number; purposes: string[] }[] }>('/api/huvela/ui/occupational-health/settings', {
  isEmpty: data => data.items.length === 0,
});
const schema = z.object({ minimum: z.number().int().min(5).max(10), reason: z.string().trim().min(1).max(1000) });
const state = reactive({ minimum: 10, reason: '' });
const open = ref(false);
const save = useHuvelaCommand<z.infer<typeof schema>, number>('PATCH', '/api/huvela/ui/safety/settings');
function edit(minimum: number) {
  state.minimum = minimum;
  state.reason = '';
  open.value = true;
}
async function submit() {
  if (!await save.run(state)) return;
  open.value = false;
  await settings.refresh();
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <UCard>
      <ImansSectionHeader
        :title="t(`${key}.minimum`)"
        :description="t(`${key}.minimum_help`)"
      />
      <HuvelaRegion
        :query="settings"
        :empty="{ icon: 'i-lucide-users', title: t(`${key}.minimum`) }"
      >
        <template #default="{ data }">
          <p>{{ t(`${key}.configured`, { count: data.minimum }) }}</p>
          <p>{{ t(`${key}.effective`, { count: data.effectiveMinimum }) }}</p>
          <UButton
            v-if="data.canEdit"
            size="sm"
            variant="outline"
            :label="t(`${key}.edit_minimum`)"
            @click="edit(data.minimum)"
          />
        </template>
      </HuvelaRegion>
    </UCard>
    <template v-if="configureHealth">
      <UCard>
        <ImansSectionHeader :title="t(`${key}.protocols`)" />
        <HuvelaRegion
          :query="protocols"
          :empty="{ icon: 'i-lucide-clipboard-list', title: t(`${key}.no_protocols`) }"
        >
          <template #default="{ data }">
            <ul class="divide-y divide-default">
              <li
                v-for="protocol in data.items"
                :key="protocol.id"
                class="py-2"
              >
                <p>{{ t(`${key}.interval`, { procedure: protocol.procedure, months: protocol.months }) }}</p>
                <p class="text-muted">
                  {{ protocol.purposes.map(purpose => t(`huvela.occupational_health.mine.purpose.${purpose}`)).join(', ') }}
                </p>
              </li>
            </ul>
          </template>
        </HuvelaRegion>
      </UCard>
      <UCard>
        <ImansSectionHeader
          :title="t(`${key}.certificates`)"
          :description="t(`${key}.certificates_help`)"
        />
        <HuvelaRegion
          v-if="certificates"
          :query="certificates"
          :empty="{ icon: 'i-lucide-file-lock', title: t(`${key}.certificates`) }"
        >
          <template #default="{ data }">
            <p>{{ t(`${key}.${data.mode}`) }}</p>
            <UButton
              size="sm"
              variant="outline"
              :label="t(`${key}.edit_certificate_mode`)"
              @click="editCertificate(data)"
            />
          </template>
        </HuvelaRegion>
        <UButton
          v-if="session.can('huvela.access.manage')"
          size="sm"
          variant="outline"
          to="/huvela/settings/access/grants"
          :label="t(`${key}.grants`)"
        />
      </UCard>
      <UCard>
        <ImansSectionHeader
          :title="t(`${key}.providers`)"
          :description="t(`${key}.providers_help`)"
        />
        <HuvelaRegion
          v-if="clinics"
          :query="clinics"
          :empty="{ icon: 'i-lucide-stethoscope', title: t('huvela.occupational_health.exam_action.no_clinics') }"
        >
          <template #default="{ data }">
            <ul class="divide-y divide-default">
              <li
                v-for="clinic in data.parties"
                :key="clinic.id"
                class="py-2"
              >
                {{ clinic.name }}
              </li>
            </ul>
          </template>
        </HuvelaRegion>
        <UButton
          v-if="session.can('huvela.people.manage')"
          size="sm"
          variant="outline"
          to="/huvela/people/external-parties"
          :label="t(`${key}.providers`)"
        />
      </UCard>
    </template>
    <UCard v-if="configureHealth">
      <CustodySettings />
    </UCard>
    <UCard>
      <ImansSectionHeader
        :title="t(`${key}.metric`)"
        :description="t(`${key}.metric_help`)"
      />
      <MetricSettings />
      <UButton
        v-if="session.can('huvela.safety.statistics_view')"
        size="sm"
        variant="outline"
        to="/huvela/safety/statistics"
        :label="t(`${key}.statistics`)"
      />
    </UCard>
    <UCard v-if="session.can('huvela.obligations.configure')">
      <ImansSectionHeader
        :title="t(`${key}.transmission`)"
        :description="t(`${key}.transmission_help`)"
      />
      <UButton
        size="sm"
        variant="outline"
        to="/huvela/settings/obligations"
        :label="t(`${key}.transmission`)"
      />
    </UCard>
    <UCard>
      <ImansSectionHeader
        :title="t(`${key}.catalogs`)"
        :description="t(`${key}.catalogs_help`)"
      />
      <UButton
        v-if="session.can('huvela.catalog.view')"
        size="sm"
        variant="outline"
        to="/huvela/settings/catalogs"
        :label="t(`${key}.catalogs`)"
      />
    </UCard>
  </div>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${key}.edit_minimum`)"
    form-id="health-safety-minimum"
    :loading="save.pending"
  >
    <UForm
      id="health-safety-minimum"
      :schema="schema"
      :state="state"
      class="flex flex-col gap-4"
      @submit="submit"
    >
      <UFormField
        name="minimum"
        :label="t(`${key}.minimum`)"
        required
      >
        <UInput
          v-model.number="state.minimum"
          type="number"
          :min="5"
          :max="10"
        />
      </UFormField>
      <UFormField
        name="reason"
        :label="t(`${key}.reason`)"
        required
      >
        <UTextarea
          v-model="state.reason"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="save.message" />
    </UForm>
  </ImansFormSlideover>
  <ImansFormSlideover
    v-model:open="certificateOpen"
    :title="t(`${key}.edit_certificate_mode`)"
    form-id="certificate-review-mode"
    :loading="saveCertificate.pending"
  >
    <UForm
      id="certificate-review-mode"
      :schema="certificateSchema"
      :state="certificateForm"
      class="flex flex-col gap-4"
      @submit="submitCertificate"
    >
      <UFormField
        name="mode"
        :label="t(`${key}.certificates`)"
        required
      >
        <USelect
          v-model="certificateForm.mode"
          :items="certificateChoices"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="saveCertificate.message" />
    </UForm>
  </ImansFormSlideover>
</template>
