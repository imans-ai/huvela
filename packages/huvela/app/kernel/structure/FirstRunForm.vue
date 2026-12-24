<script setup lang="ts">
/**
 * The first run (ADR 0004): a few answers about the company create its Legal Entity and its head
 * office. Everything else is defaulted: the head office takes the company's name, tax identifier
 * and time zone unless told otherwise. Emits `done` once both exist.
 */
import { computed } from 'vue';
import { useHuvelaCommand } from '../screens';
import AddressFields from './AddressFields.vue';
import { browserTimeZone, newIdempotencyKey, showFailure } from './failure';
import { firstRunInput, firstRunSchema, firstRunState, timeZoneNames } from './forms';
import { useIdentifierKinds } from './queries';

const emit = defineEmits<{ done: [] }>();

const { t } = useI18n();
const form = useImansForm(firstRunSchema, firstRunState({ timeZone: browserTimeZone() }));
const idempotencyKey = newIdempotencyKey();
const kinds = useIdentifierKinds(() => form.state.country);
const kindItems = computed(() => (kinds.data?.legalEntity ?? []).map(kind => ({ value: kind.code, label: t(kind.labelKey) })));
const zones = timeZoneNames();

const command = useHuvelaCommand<ReturnType<typeof firstRunInput>, unknown>('POST', '/api/huvela/ui/structure/first-run');

async function onSubmit() {
  const done = await command.run(firstRunInput(form.state), { idempotencyKey });
  if (!done) {
    const fields = command.fields.map(field => (field === 'establishment.registrationNumber' ? 'registrationNumber' : field));
    showFailure(form, { fields, message: command.message }, Object.keys(form.state));
    return;
  }
  form.markSaved();
  emit('done');
}
</script>

<template>
  <UForm
    :id="form.id"
    :ref="form.id"
    :schema="form.schema"
    :state="form.state"
    class="flex flex-col gap-10"
    @submit="onSubmit"
  >
    <ImansFormSection
      :title="t('huvela.structure.first_run.company.title')"
      :description="t('huvela.structure.first_run.company.description')"
    >
      <UFormField
        name="country"
        :label="t('huvela.structure.fields.country')"
        :description="t('huvela.structure.fields.country_help')"
        required
      >
        <UInput
          v-model="form.state.country"
          class="w-full"
          maxlength="2"
          autocomplete="country"
        />
      </UFormField>
      <UFormField
        v-if="kindItems.length > 1"
        name="taxIdKind"
        :label="t('huvela.structure.fields.tax_id_kind')"
      >
        <USelect
          v-model="form.state.taxIdKind"
          class="w-full"
          :items="kindItems"
        />
      </UFormField>
      <UFormField
        name="taxId"
        :label="t('huvela.structure.fields.tax_id')"
        required
      >
        <UInput
          v-model="form.state.taxId"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="legalName"
        :label="t('huvela.structure.fields.legal_name')"
        required
      >
        <UInput
          v-model="form.state.legalName"
          class="w-full"
          autocomplete="organization"
        />
      </UFormField>
      <UFormField
        name="tradeName"
        :label="t('huvela.structure.fields.trade_name')"
        :hint="t('huvela.structure.fields.optional')"
      >
        <UInput
          v-model="form.state.tradeName"
          class="w-full"
        />
      </UFormField>
      <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
        <UFormField
          name="currency"
          :label="t('huvela.structure.fields.currency')"
          :description="t('huvela.structure.fields.currency_help')"
          required
        >
          <UInput
            v-model="form.state.currency"
            class="w-full"
            maxlength="3"
          />
        </UFormField>
        <UFormField
          name="timeZone"
          :label="t('huvela.structure.fields.time_zone')"
          required
        >
          <USelectMenu
            v-model="form.state.timeZone"
            class="w-full"
            :items="zones"
          />
        </UFormField>
      </div>
    </ImansFormSection>

    <ImansFormSection
      :title="t('huvela.structure.first_run.site.title')"
      :description="t('huvela.structure.first_run.site.description')"
    >
      <UFormField
        name="siteName"
        :label="t('huvela.structure.fields.name')"
        :hint="t('huvela.structure.fields.optional')"
      >
        <UInput
          v-model="form.state.siteName"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="registrationNumber"
        :label="t('huvela.structure.fields.registration_number')"
        :description="t('huvela.structure.first_run.site.registration_help')"
      >
        <UInput
          v-model="form.state.registrationNumber"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="subdivision"
        :label="t('huvela.structure.fields.subdivision')"
        :description="t('huvela.structure.fields.subdivision_help')"
      >
        <UInput
          v-model="form.state.subdivision"
          class="w-full"
        />
      </UFormField>
      <AddressFields v-model:address="form.state.address" />
    </ImansFormSection>

    <div class="flex flex-col gap-4">
      <ImansFormError :message="form.formError.value" />
      <div class="flex justify-end">
        <UButton
          type="submit"
          color="primary"
          :label="t('huvela.structure.first_run.submit')"
          :loading="command.pending"
        />
      </div>
    </div>
  </UForm>
</template>
