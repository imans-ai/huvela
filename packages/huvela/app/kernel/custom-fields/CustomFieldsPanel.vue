<script setup lang="ts">
/**
 * The field renderer: the Custom Fields of one record of an entity (a Person, an Employment
 * Relationship), each with its value on the date, as the access module lets the viewer see it. A
 * value of a class the viewer may not read says so instead of looking empty; an archived field
 * shows only while it holds a value. A viewer holding the entity's write capability edits a value
 * in a slideover; the server still decides every write.
 *
 * ```vue
 * <CustomFieldsPanel entity="people.person" :record-id="person.id" />
 * ```
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../screens';
import { useTimeFormat } from '../time';
import CustomFieldValueForm from './CustomFieldValueForm.vue';
import { useCustomFieldValues } from './queries';
import { type CustomField, type FieldRow, type ValueEntry, fieldRows, labelOf, valueText } from './types';

const props = defineProps<{ entity: string; recordId: string; on?: string }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const values = useCustomFieldValues(() => props.entity, () => props.recordId, () => props.on);
const canWrite = computed(() => (values.data ? session.can(values.data.capabilities.write) : false));
const editing = ref<{ field: CustomField; entry: ValueEntry | null } | null>(null);
const formOpen = ref(false);

const rows = computed(() => (values.data ? fieldRows(values.data, props.recordId) : []));
const nameOf = (field: CustomField) => labelOf(field.labels, locale.value, values.data?.defaultLocale ?? null, field.key);

function shown(row: FieldRow): string {
  if (row.reading.state === 'hidden') return t('huvela.custom_fields.values.hidden');
  if (row.reading.state === 'empty') return t('huvela.custom_fields.values.empty');
  return valueText(row.field, row.reading.entry, {
    locale: locale.value,
    defaultLocale: values.data?.defaultLocale ?? null,
    translate: key => t(key),
    date: date => format.date(date),
  });
}

function since(row: FieldRow): string | null {
  if (row.reading.state !== 'value' || !row.reading.entry.from) return null;
  return t('huvela.custom_fields.values.since', { date: format.date(row.reading.entry.from) });
}

function edit(row: FieldRow) {
  editing.value = { field: row.field, entry: row.reading.state === 'value' ? row.reading.entry : null };
  formOpen.value = true;
}

const empty = computed(() => ({
  icon: 'i-lucide-text-cursor-input',
  title: t('huvela.custom_fields.panel.empty.title'),
  description: t('huvela.custom_fields.panel.empty.description'),
}));
</script>

<template>
  <HuvelaRegion
    :query="values"
    :empty="empty"
  >
    <template #default>
      <dl class="flex flex-col">
        <div
          v-for="row in rows"
          :key="row.field.id"
          class="flex flex-wrap items-center justify-between gap-2 border-b border-default py-3 last:border-b-0"
        >
          <div class="flex min-w-0 flex-col">
            <dt class="text-sm text-muted">
              {{ nameOf(row.field) }}
              <UBadge
                v-if="row.field.archived"
                class="ms-2"
                :label="t('huvela.custom_fields.list.archived')"
                color="neutral"
                variant="outline"
              />
            </dt>
            <dd :class="row.reading.state === 'value' ? 'text-highlighted' : 'text-muted'">
              {{ shown(row) }}
              <span
                v-if="since(row)"
                class="block text-sm text-muted"
              >
                {{ since(row) }}
              </span>
            </dd>
          </div>
          <UButton
            v-if="canWrite && !row.field.archived && row.reading.state !== 'hidden'"
            :label="t('huvela.custom_fields.panel.edit')"
            :aria-label="t('huvela.custom_fields.panel.edit_named', { name: nameOf(row.field) })"
            color="neutral"
            variant="outline"
            @click="edit(row)"
          />
        </div>
      </dl>
      <CustomFieldValueForm
        v-if="editing"
        v-model:open="formOpen"
        :entity="entity"
        :record-id="recordId"
        :field="editing.field"
        :entry="editing.entry"
        :default-locale="values.data?.defaultLocale ?? null"
        @saved="values.refresh()"
      />
    </template>
  </HuvelaRegion>
</template>
