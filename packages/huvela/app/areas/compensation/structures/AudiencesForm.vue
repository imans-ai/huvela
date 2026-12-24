<script setup lang="ts">
/**
 * Who may see a structure's ranges (ADR 0061): specialists always; line managers for their reports;
 * the person their own range; candidates in an offer; everyone. Additive. For a Legal Entity in an
 * EU member state, setup proposes the person's own range and candidates.
 */
import { computed, ref, watch } from 'vue';
import { useHuvelaCommand } from '../../../kernel/screens';
import { RANGE_AUDIENCES, type RangeAudience, type StructureRow } from './model';

const props = defineProps<{ structure: Pick<StructureRow, 'id' | 'name' | 'version' | 'audiences'> }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const chosen = ref<RangeAudience[]>([...props.structure.audiences]);
watch(open, (opened) => {
  if (opened) chosen.value = [...props.structure.audiences];
});
const items = computed(() => RANGE_AUDIENCES.map(value => ({
  value,
  label: t(`huvela.compensation.structures.audiences.${value}`),
  description: t(`huvela.compensation.structures.audiences.${value}_help`),
  disabled: value === 'specialists',
})));

const save = useHuvelaCommand<{ audiences: RangeAudience[] }, StructureRow>('PUT', () => `/api/huvela/ui/compensation/structures/${props.structure.id}/audiences`);

async function onSubmit() {
  const saved = await save.run({ audiences: chosen.value }, { expectedVersion: props.structure.version });
  if (!saved) return;
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.compensation.structures.audiences.title', { name: structure.name })"
    form-id="compensation-audiences"
    :submit-label="t('huvela.compensation.structures.form.save')"
    :loading="save.pending"
    :dirty="chosen.join() !== structure.audiences.join()"
  >
    <template #intro>
      {{ t('huvela.compensation.structures.audiences.intro') }}
    </template>
    <form
      id="compensation-audiences"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UCheckboxGroup
        v-model="chosen"
        :items="items"
        :legend="t('huvela.compensation.structures.audiences.legend')"
      />
      <ImansFormError :message="save.message ?? ''" />
    </form>
  </ImansFormSlideover>
</template>
