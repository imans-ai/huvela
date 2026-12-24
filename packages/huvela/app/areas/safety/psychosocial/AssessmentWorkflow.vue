<script setup lang="ts">
import { useHuvelaCommand } from '../../../kernel/screens';
import { type AssessmentDetail, psychosocialCopy as key, psychosocialUrl } from './index';

const props = defineProps<{ row: AssessmentDetail }>();
const emit = defineEmits<{ saved: [] }>();
const { t } = useI18n();
const action = ref<'open' | 'close' | 'evidence' | 'conclusions' | 'release'>('open');
const visible = ref(false);
const kind = ref<'document' | 'climate_theme' | 'goal_statistics'>('document');
const referenceId = ref('');
const referenceKey = ref('');
const summary = ref('');
const actionIds = ref('');
const draft = () => ({ factor: '', level: '', basis: '', evidenceIds: [] as string[] });
const findings = ref([draft()]);
const command = useHuvelaCommand<Record<string, unknown>, unknown>('POST', () => `${psychosocialUrl}-${action.value}`);
const refs = computed(() => props.row.evidence.map(item => ({ value: item.id, label: `${t(`${key}.kinds.${item.kind}`)} · ${item.referenceId}` })));

function begin(next: typeof action.value) {
  action.value = next;
  visible.value = true;
}

async function submit() {
  const fields = action.value === 'evidence'
    ? { kind: kind.value, referenceId: referenceId.value, referenceKey: kind.value === 'document' ? '' : referenceKey.value }
    : action.value === 'conclusions'
      ? { conclusions: findings.value }
      : action.value === 'release' ? { text: summary.value, actionIds: actionIds.value.split(',').map(id => id.trim()).filter(Boolean) } : {};
  if (!await command.run({ assessmentId: props.row.id, ...fields }, { expectedVersion: props.row.version })) return;
  visible.value = false;
  referenceId.value = '';
  referenceKey.value = '';
  emit('saved');
}
</script>

<template>
  <div class="flex flex-wrap gap-2">
    <UButton
      v-if="row.state === 'planned'"
      :label="t(`${key}.actions.open`)"
      @click="begin('open')"
    />
    <UButton
      v-if="row.state === 'collecting'"
      :label="t(`${key}.actions.close`)"
      @click="begin('close')"
    />
    <UButton
      v-if="row.state !== 'concluded'"
      :label="t(`${key}.actions.evidence`)"
      variant="outline"
      @click="begin('evidence')"
    />
    <UButton
      v-if="row.state === 'analysing'"
      :label="t(`${key}.actions.conclusions`)"
      @click="begin('conclusions')"
    />
    <UButton
      v-if="row.state === 'concluded' && !row.summary"
      :label="t(`${key}.actions.release`)"
      @click="begin('release')"
    />
  </div>
  <ImansFormSlideover
    v-model:open="visible"
    form-id="huvela-psychosocial-transition"
    :title="t(`${key}.actions.${action}`)"
    :submit-label="t(`${key}.save`)"
    :loading="command.pending"
  >
    <form
      id="huvela-psychosocial-transition"
      class="grid gap-4"
      @submit.prevent="submit"
    >
      <p v-if="action === 'open' || action === 'close'">
        {{ t(`${key}.confirm.${action}`) }}
      </p>
      <template v-else-if="action === 'evidence'">
        <UFormField :label="t(`${key}.evidenceKind`)">
          <USelect
            v-model="kind"
            :items="(['document', 'climate_theme', 'goal_statistics'] as const).map((value) => ({ value, label: t(`${key}.kinds.${value}`) }))"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t(`${key}.referenceId`)">
          <UInput
            v-model="referenceId"
            required
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-if="kind !== 'document'"
          :label="t(`${key}.referenceKey`)"
        >
          <UInput
            v-model="referenceKey"
            required
            class="w-full"
          />
        </UFormField>
      </template>
      <template v-else-if="action === 'conclusions'">
        <p>{{ t(`${key}.noPeople`) }}</p>
        <fieldset
          v-for="(finding, index) in findings"
          :key="index"
          class="grid gap-3"
        >
          <UFormField :label="t(`${key}.factors.label`)">
            <UInput
              v-model="finding.factor"
              required
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t(`${key}.level`)">
            <UInput
              v-model="finding.level"
              required
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t(`${key}.basis`)">
            <UTextarea
              v-model="finding.basis"
              required
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t(`${key}.evidence`)">
            <USelectMenu
              v-model="finding.evidenceIds"
              multiple
              value-key="value"
              :items="refs"
              class="w-full"
            />
          </UFormField>
        </fieldset>
        <UButton
          type="button"
          variant="outline"
          :label="t(`${key}.addFactor`)"
          @click="findings.push(draft())"
        />
      </template>
      <template v-else>
        <p>{{ t(`${key}.noPeople`) }}</p>
        <UFormField :label="t(`${key}.summary`)">
          <UTextarea
            v-model="summary"
            required
            class="w-full"
          />
        </UFormField>
        <UFormField :label="t(`${key}.actionRefs`)">
          <UInput
            v-model="actionIds"
            class="w-full"
          />
        </UFormField>
      </template>
      <p
        v-if="command.message"
        role="alert"
      >
        {{ command.message }}
      </p>
    </form>
  </ImansFormSlideover>
</template>
