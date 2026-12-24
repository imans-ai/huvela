<script setup lang="ts">
/**
 * The fields of a postal address inside a structure form. Its country, state and municipality are
 * the record's jurisdiction and live beside it, not here. Internal to the module's forms.
 */
import type { AddressState } from './forms';

/** The form's address state, edited in place (`v-model:address`). */
const address = defineModel<AddressState>('address', { required: true });

const { t } = useI18n();
</script>

<template>
  <fieldset class="flex flex-col gap-4">
    <legend class="mb-2 text-sm font-medium text-highlighted">
      {{ t('huvela.structure.fields.address') }}
    </legend>
    <UFormField
      name="address.street"
      :label="t('huvela.structure.fields.street')"
    >
      <UInput
        v-model="address.street"
        class="w-full"
        autocomplete="address-line1"
      />
    </UFormField>
    <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
      <UFormField
        name="address.number"
        :label="t('huvela.structure.fields.number')"
      >
        <UInput
          v-model="address.number"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="address.complement"
        :label="t('huvela.structure.fields.complement')"
      >
        <UInput
          v-model="address.complement"
          class="w-full"
          autocomplete="address-line2"
        />
      </UFormField>
    </div>
    <UFormField
      name="address.district"
      :label="t('huvela.structure.fields.district')"
    >
      <UInput
        v-model="address.district"
        class="w-full"
      />
    </UFormField>
    <div class="grid grid-cols-1 gap-4 @md:grid-cols-2">
      <UFormField
        name="address.city"
        :label="t('huvela.structure.fields.city')"
      >
        <UInput
          v-model="address.city"
          class="w-full"
          autocomplete="address-level2"
        />
      </UFormField>
      <UFormField
        name="address.postalCode"
        :label="t('huvela.structure.fields.postal_code')"
      >
        <UInput
          v-model="address.postalCode"
          class="w-full"
          autocomplete="postal-code"
        />
      </UFormField>
    </div>
  </fieldset>
</template>
