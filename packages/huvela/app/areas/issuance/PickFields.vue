<script setup lang="ts">
import { copy, type Due, type Pick } from './model';

const props = defineProps<{ row: Due; pick?: Pick }>();
const emit = defineEmits<{ update: [Pick | undefined] }>();
const { t } = useI18n();
const options = computed(() => props.row.options.map(r => ({ label: r.label, value: r.id })));
const sizes = computed(() => props.row.options.find(r => r.id === props.pick?.optionId)?.sizes ?? []);

function toggle(checked: boolean | 'indeterminate') {
  emit('update', checked === true ? { source: props.row.source, key: props.row.key, quantity: props.row.quantity ?? 1, optionId: props.row.options.length === 1 ? props.row.options[0]?.id : undefined, size: props.row.size ?? undefined } : undefined);
}

function patch(delta: Partial<Pick>) {
  if (props.pick) emit('update', { ...props.pick, ...delta });
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <UCheckbox
      :model-value="Boolean(pick)"
      :label="t(`${copy}.counter.include`)"
      :disabled="row.needsGuidance && !options.length"
      @update:model-value="toggle"
    />
    <p
      v-if="row.needsGuidance && !options.length"
      class="text-sm text-muted"
    >
      {{ t(`${copy}.counter.no_options`) }}
    </p>
    <template v-if="pick">
      <UFormField
        v-if="options.length"
        :label="t(`${copy}.counter.model`)"
        required
      >
        <USelect
          :model-value="pick.optionId"
          :items="options"
          class="w-full"
          @update:model-value="patch({ optionId: $event, size: row.size ?? undefined })"
        />
      </UFormField>
      <div class="grid gap-3 @3xl:grid-cols-2">
        <UFormField
          :label="t(`${copy}.counter.quantity`)"
          required
        >
          <UInput
            type="number"
            :model-value="pick.quantity"
            min="1"
            :readonly="row.quantity !== undefined"
            class="w-full"
            @update:model-value="patch({ quantity: Number($event) })"
          />
        </UFormField>
        <UFormField
          v-if="sizes.length"
          :label="t(`${copy}.counter.size`)"
          required
        >
          <USelect
            :model-value="pick.size"
            :items="sizes"
            class="w-full"
            @update:model-value="patch({ size: $event })"
          />
        </UFormField>
      </div>
      <UFormField
        v-if="row.conditions?.length"
        :label="t('huvela.assets.equipment.fields.condition')"
        required
      >
        <USelect
          :model-value="pick.condition"
          :items="row.conditions.map(item => ({ value: item.value, label: t(item.labelKey) }))"
          class="w-full"
          @update:model-value="patch({ condition: $event })"
        />
      </UFormField>
      <UFormField
        v-if="row.needsGuidance"
        :label="t(`${copy}.counter.guidance`)"
        required
      >
        <UTextarea
          :model-value="pick.guidance"
          maxlength="2000"
          class="w-full"
          @update:model-value="patch({ guidance: $event })"
        />
      </UFormField>
      <UFormField
        v-if="row.needsGuidance"
        :label="t(`${copy}.counter.exception`)"
        :description="t(`${copy}.counter.exception_help`)"
      >
        <UInput
          :model-value="pick.exceptionReason"
          maxlength="2000"
          class="w-full"
          @update:model-value="patch({ exceptionReason: String($event ?? '') })"
        />
      </UFormField>
    </template>
  </div>
</template>
