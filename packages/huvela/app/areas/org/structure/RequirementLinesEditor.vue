<script setup lang="ts">
/**
 * Edits one list of structured requirements of a job description (certifications, licences or
 * languages): a name, a level for languages, and whether it is required or preferred. Rows with an
 * empty name are dropped when the form is sent.
 */
import { computed } from 'vue';
import type { RequirementLineState } from './model';

const props = withDefaults(defineProps<{
  name: string;
  label: string;
  /** Languages carry a level ("B2", "fluent"). */
  withLevel?: boolean;
}>(), { withLevel: false });
const lines = defineModel<RequirementLineState[]>({ required: true });

const { t } = useI18n();
const strengths = computed(() => [
  { value: 'required' as const, label: t('huvela.org.structure.architecture.strengths.required') },
  { value: 'preferred' as const, label: t('huvela.org.structure.architecture.strengths.preferred') },
]);

function add() {
  lines.value = [...lines.value, { name: '', level: '', strength: 'preferred' }];
}

function remove(index: number) {
  lines.value = lines.value.filter((_, position) => position !== index);
}

function update(index: number, patch: Partial<RequirementLineState>) {
  lines.value = lines.value.map((line, position) => (position === index ? { ...line, ...patch } : line));
}
</script>

<template>
  <UFormField
    :name="props.name"
    :label="props.label"
    :hint="t('huvela.org.structure.fields.optional')"
  >
    <div class="flex flex-col gap-3">
      <div
        v-for="(line, index) in lines"
        :key="index"
        class="grid grid-cols-1 gap-2 @md:grid-cols-[1fr_8rem_9rem_auto]"
      >
        <UInput
          :model-value="line.name"
          :aria-label="t('huvela.org.structure.architecture.requirement_name')"
          class="w-full"
          @update:model-value="update(index, { name: String($event) })"
        />
        <UInput
          v-if="props.withLevel"
          :model-value="line.level"
          :aria-label="t('huvela.org.structure.architecture.requirement_level')"
          :placeholder="t('huvela.org.structure.architecture.requirement_level')"
          class="w-full"
          @update:model-value="update(index, { level: String($event) })"
        />
        <div v-else />
        <USelect
          :model-value="line.strength"
          :items="strengths"
          :aria-label="t('huvela.org.structure.architecture.strength')"
          class="w-full"
          @update:model-value="update(index, { strength: $event as RequirementLineState['strength'] })"
        />
        <UButton
          icon="i-lucide-x"
          color="neutral"
          variant="ghost"
          :aria-label="t('huvela.org.structure.architecture.remove_line')"
          @click="remove(index)"
        />
      </div>
      <div>
        <UButton
          :label="t('huvela.org.structure.architecture.add_line')"
          icon="i-lucide-plus"
          color="neutral"
          variant="outline"
          @click="add"
        />
      </div>
    </div>
  </UFormField>
</template>
