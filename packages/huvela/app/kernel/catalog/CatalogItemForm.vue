<script setup lang="ts">
/**
 * Adds an Organization Item to a kind, or relabels and remaps one, in a slideover on the pattern of
 * `LegalEntityForm`. Labels are written per locale (at least one); the code is the Organization's
 * own and is refused when it is an official code. The mapping offers every Official Item of the
 * tables in use; a pack that requires one does not offer an unmapped item to its Legal Entities.
 */
import { computed, watch } from 'vue';
import { useAddCatalogItem, useMapCatalogItem, useRelabelCatalogItem } from './queries';
import {
  type CatalogItem, LABEL_LOCALES, NO_MAPPING, type OfficialTable, type OrganizationItem, catalogItemSchema, catalogItemState, mappingChoices, mappingOf,
  newItemInput, relabelInput,
} from './types';

const props = withDefaults(defineProps<{ kind: string; tables: readonly OfficialTable[]; item?: OrganizationItem | null }>(), { item: null });
const emit = defineEmits<{ saved: [item: CatalogItem] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const editing = computed(() => props.item !== null);
const form = useImansForm(catalogItemSchema, catalogItemState(props.item));
let idempotencyKey = `catalog:${globalThis.crypto.randomUUID()}`;

watch(open, (opened) => {
  if (!opened) return;
  form.reset(catalogItemState(props.item));
  idempotencyKey = `catalog:${globalThis.crypto.randomUUID()}`;
});

const mappingItems = computed(() => [
  { value: NO_MAPPING, label: t('huvela.catalog.form.no_mapping') },
  ...mappingChoices(props.tables, key => t(key)),
]);

const add = useAddCatalogItem();
const relabel = useRelabelCatalogItem(() => props.item?.id ?? '');
const map = useMapCatalogItem(() => props.item?.id ?? '');
const FIELDS = ['code', 'labels', 'activeFrom', 'mapping'];

function showFailure(command: { fields: readonly string[]; message: string | undefined }) {
  const named = command.fields.filter(field => FIELDS.includes(field));
  const message = command.message ?? '';
  form.clearErrors();
  if (named.length > 0) form.setServerErrors(Object.fromEntries(named.map(field => [field, message])));
  else form.formError.value = message;
}

async function onSubmit() {
  let saved: CatalogItem | undefined;
  if (!props.item) {
    saved = await add.run(newItemInput(props.kind, form.state), { idempotencyKey });
    if (!saved) {
      showFailure(add);
      return;
    }
  }
  else {
    saved = await relabel.run(relabelInput(form.state), { expectedVersion: props.item.version });
    if (!saved) {
      showFailure(relabel);
      return;
    }
    const before = props.item.mapping ? `${props.item.mapping.pack}:${props.item.mapping.code}` : NO_MAPPING;
    if (form.state.mapping !== before) {
      saved = await map.run({ mapping: mappingOf(form.state.mapping) }, { expectedVersion: saved.version ?? undefined });
      if (!saved) {
        showFailure(map);
        return;
      }
    }
  }
  form.markSaved();
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="editing ? t('huvela.catalog.form.edit_title') : t('huvela.catalog.form.create_title')"
    :form-id="form.id"
    :submit-label="t('huvela.catalog.form.save')"
    :loading="add.pending || relabel.pending || map.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.catalog.form.intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="code"
        :label="t('huvela.catalog.fields.code')"
        :description="t('huvela.catalog.form.code_help')"
        required
      >
        <UInput
          v-model="form.state.code"
          class="w-full"
          :disabled="editing"
          autocomplete="off"
        />
      </UFormField>
      <UFormField
        name="labels"
        :label="t('huvela.catalog.fields.labels')"
        :description="t('huvela.catalog.form.labels_help')"
        required
      >
        <div class="flex flex-col gap-2">
          <UInput
            v-for="locale in LABEL_LOCALES"
            :key="locale"
            v-model="form.state.labels[locale]"
            class="w-full"
            :aria-label="t(`huvela.catalog.locales.${locale.replace('-', '_')}`)"
          >
            <template #leading>
              <span class="text-xs text-muted">
                {{ locale }}
              </span>
            </template>
          </UInput>
        </div>
      </UFormField>
      <UFormField
        v-if="!editing"
        name="activeFrom"
        :label="t('huvela.catalog.fields.active_from')"
        :hint="t('huvela.catalog.fields.optional')"
        :description="t('huvela.catalog.form.active_from_help')"
      >
        <UInput
          v-model="form.state.activeFrom"
          class="w-full"
          type="date"
        />
      </UFormField>
      <UFormField
        v-if="tables.length > 0"
        name="mapping"
        :label="t('huvela.catalog.fields.mapping')"
        :description="t('huvela.catalog.form.mapping_help')"
      >
        <USelectMenu
          v-model="form.state.mapping"
          class="w-full"
          :items="mappingItems"
          value-key="value"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
