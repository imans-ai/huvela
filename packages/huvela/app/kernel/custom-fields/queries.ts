/**
 * The custom-fields module's composables: its reads and its commands. Exported by the module's
 * client entry (`./index.ts`); the components of this folder import them from here.
 */
import { type MaybeRefOrGetter, ref, toValue } from 'vue';
import { useI18n, useImansConfirm, useToast } from '#imports';
import { type HuvelaCommand, type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../screens';
import type { CustomField, CustomFieldValues, CustomFields, ValueEntry, changeFieldInput, newFieldInput, setValueInput } from './types';

const BASE = '/api/huvela/ui/custom-fields';

/** Every Extensible Entity with its fields, and the choices a new field offers. */
export function useCustomFields(): HuvelaQuery<CustomFields> {
  return useHuvelaQuery<CustomFields>(`${BASE}/fields`, { isEmpty: data => data.entities.length === 0 });
}

/** A record's Custom Field values on a date, as the access module lets the reader see them. */
export function useCustomFieldValues(entity: MaybeRefOrGetter<string>, recordId: MaybeRefOrGetter<string>, on?: MaybeRefOrGetter<string | undefined>): HuvelaQuery<CustomFieldValues> {
  return useHuvelaQuery<CustomFieldValues>(`${BASE}/values`, {
    query: () => ({ entity: toValue(entity), recordId: toValue(recordId), on: toValue(on) }),
    isEmpty: data => data.fields.length === 0,
  });
}

export function useCreateCustomField(): HuvelaCommand<ReturnType<typeof newFieldInput>, CustomField> {
  return useHuvelaCommand<ReturnType<typeof newFieldInput>, CustomField>('POST', `${BASE}/fields`);
}

export function useChangeCustomField(id: MaybeRefOrGetter<string>): HuvelaCommand<ReturnType<typeof changeFieldInput>, CustomField> {
  return useHuvelaCommand<ReturnType<typeof changeFieldInput>, CustomField>('PATCH', () => `${BASE}/fields/${toValue(id)}`);
}

export function useSetCustomFieldValue(): HuvelaCommand<ReturnType<typeof setValueInput>, { field: string; value: ValueEntry | null }> {
  return useHuvelaCommand<ReturnType<typeof setValueInput>, { field: string; value: ValueEntry | null }>('POST', `${BASE}/values`);
}

/** Archives a field after a confirmation: it keeps its values and takes no new ones. */
export function useArchiveCustomField() {
  const { t } = useI18n();
  const confirm = useImansConfirm();
  const toast = useToast();
  const target = ref('');
  const command = useHuvelaCommand<Record<string, never>, CustomField>('POST', () => `${BASE}/fields/${target.value}/archive`);

  async function run(field: { id: string; version: number }, name: string): Promise<boolean> {
    const confirmed = await confirm({
      title: t('huvela.custom_fields.archive.title', { name }),
      description: t('huvela.custom_fields.archive.description'),
      confirmLabel: t('huvela.custom_fields.archive.confirm'),
      destructive: true,
    });
    if (!confirmed) return false;
    target.value = field.id;
    const done = await command.run({}, { expectedVersion: field.version });
    if (done === undefined) {
      toast.add({ title: command.message, color: 'error', icon: 'i-lucide-circle-alert' });
      return false;
    }
    toast.add({ title: t('huvela.custom_fields.archive.done', { name }), color: 'success', icon: 'i-lucide-check' });
    return true;
  }

  return {
    get pending() {
      return command.pending;
    },
    run,
  };
}
