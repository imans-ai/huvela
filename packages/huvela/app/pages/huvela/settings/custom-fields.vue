<script setup lang="ts">
/**
 * Settings → Custom Fields: for each kind of record an area lets the Organization extend, its
 * fields with their type, Data Class and effective dating. An owner defines a field, relabels it,
 * adds or retires options, and archives it; an archived field keeps its values.
 */
import { type CustomField, CustomFieldForm, labelOf, useArchiveCustomField, useCustomFields } from '../../../kernel/custom-fields';
import { HuvelaRegion, HuvelaTable, blankTableHeader } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.custom_fields.nav.custom_fields' }],
  permission: 'huvela.customfields.view',
});

const { t, locale } = useI18n();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.customfields.manage'));
const fields = useCustomFields();
const archiving = useArchiveCustomField();
const formOpen = ref(false);
const entity = ref('');
const editing = ref<CustomField | null>(null);

const nameOf = (field: CustomField) => labelOf(field.labels, locale.value, fields.data?.defaultLocale ?? null, field.key);

function openCreate(key: string) {
  entity.value = key;
  editing.value = null;
  formOpen.value = true;
}

function openEdit(field: CustomField) {
  entity.value = field.entity;
  editing.value = field;
  formOpen.value = true;
}

async function archive(field: CustomField) {
  if (await archiving.run(field, nameOf(field))) await fields.refresh();
}

const columns = computed(() => [
  { accessorKey: 'label', header: t('huvela.custom_fields.fields.label') },
  { accessorKey: 'type', header: t('huvela.custom_fields.fields.type') },
  { accessorKey: 'dataClass', header: t('huvela.custom_fields.fields.data_class') },
  { accessorKey: 'effectiveDated', header: t('huvela.custom_fields.list.dating') },
  { id: 'actions', header: blankTableHeader },
]);

const empty = computed(() => ({
  icon: 'i-lucide-text-cursor-input',
  title: t('huvela.custom_fields.list.empty.title'),
  description: t('huvela.custom_fields.list.empty.description'),
}));
</script>

<template>
  <ImansPage
    id="huvela-custom-fields"
    width="wide"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-text-cursor-input"
        :title="t('huvela.custom_fields.nav.custom_fields')"
        :description="t('huvela.custom_fields.list.intro')"
      />
    </template>
    <HuvelaRegion
      :query="fields"
      :empty="empty"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <UCard
            v-for="item in data.entities"
            :key="item.key"
          >
            <ImansSectionHeader
              :title="t(item.labelKey)"
              :description="item.example ? t('huvela.custom_fields.list.example') : undefined"
              :level="3"
            >
              <template #actions>
                <UButton
                  v-if="canManage"
                  :label="t('huvela.custom_fields.list.new')"
                  :aria-label="t('huvela.custom_fields.list.new_named', { name: t(item.labelKey) })"
                  icon="i-lucide-plus"
                  color="primary"
                  @click="openCreate(item.key)"
                />
              </template>
            </ImansSectionHeader>
            <p
              v-if="item.fields.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.custom_fields.list.no_fields') }}
            </p>
            <HuvelaTable
              v-else
              :data="item.fields"
              :caption="t(item.labelKey)"
            >
              <template #table>
                <UTable
                  :data="[...item.fields]"
                  :columns="columns"
                  :caption="t(item.labelKey)"
                >
                  <template #label-cell="{ row }">
                    <div class="flex flex-col">
                      <div class="flex flex-wrap items-center gap-2">
                        <span class="font-medium text-highlighted">
                          {{ nameOf(row.original) }}
                        </span>
                        <UBadge
                          v-if="row.original.archived"
                          :label="t('huvela.custom_fields.list.archived')"
                          color="neutral"
                          variant="outline"
                        />
                      </div>
                      <span class="text-sm text-muted">
                        {{ t('huvela.custom_fields.list.code', { key: row.original.key }) }}
                      </span>
                    </div>
                  </template>
                  <template #type-cell="{ row }">
                    {{ t(`huvela.custom_fields.types.${row.original.type}`) }}
                  </template>
                  <template #dataClass-cell="{ row }">
                    {{ t(`huvela.access.classes.${row.original.dataClass}`) }}
                  </template>
                  <template #effectiveDated-cell="{ row }">
                    {{ row.original.effectiveDated ? t('huvela.custom_fields.list.dated') : t('huvela.custom_fields.list.undated') }}
                  </template>
                  <template #actions-cell="{ row }">
                    <div
                      v-if="canManage && !row.original.archived"
                      class="flex justify-end gap-2"
                    >
                      <UButton
                        :label="t('huvela.custom_fields.list.edit')"
                        :aria-label="t('huvela.custom_fields.list.edit_named', { name: nameOf(row.original) })"
                        color="neutral"
                        variant="outline"
                        @click="openEdit(row.original)"
                      />
                      <UButton
                        :label="t('huvela.custom_fields.list.archive')"
                        :aria-label="t('huvela.custom_fields.list.archive_named', { name: nameOf(row.original) })"
                        :loading="archiving.pending"
                        color="neutral"
                        variant="outline"
                        @click="archive(row.original)"
                      />
                    </div>
                  </template>
                </UTable>
              </template>
              <template #card="{ row }">
                <div class="flex flex-col gap-2">
                  <div class="flex flex-col">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-medium text-highlighted">{{ nameOf(row) }}</span>
                      <UBadge
                        v-if="row.archived"
                        :label="t('huvela.custom_fields.list.archived')"
                        color="neutral"
                        variant="outline"
                      />
                    </div>
                    <span class="text-sm text-muted">{{ t('huvela.custom_fields.list.code', { key: row.key }) }}</span>
                  </div>
                  <p class="text-sm text-muted">
                    {{ t(`huvela.custom_fields.types.${row.type}`) }}
                    · {{ t(`huvela.access.classes.${row.dataClass}`) }}
                    · {{ row.effectiveDated ? t('huvela.custom_fields.list.dated') : t('huvela.custom_fields.list.undated') }}
                  </p>
                  <div
                    v-if="canManage && !row.archived"
                    class="flex flex-wrap gap-2"
                  >
                    <UButton
                      :label="t('huvela.custom_fields.list.edit')"
                      :aria-label="t('huvela.custom_fields.list.edit_named', { name: nameOf(row) })"
                      color="neutral"
                      variant="outline"
                      @click="openEdit(row)"
                    />
                    <UButton
                      :label="t('huvela.custom_fields.list.archive')"
                      :aria-label="t('huvela.custom_fields.list.archive_named', { name: nameOf(row) })"
                      :loading="archiving.pending"
                      color="neutral"
                      variant="outline"
                      @click="archive(row)"
                    />
                  </div>
                </div>
              </template>
            </HuvelaTable>
          </UCard>
          <CustomFieldForm
            v-model:open="formOpen"
            :entity="entity"
            :choices="data"
            :field="editing"
            @saved="fields.refresh()"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
