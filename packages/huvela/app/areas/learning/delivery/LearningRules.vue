<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { z } from 'zod';
import { AudiencePicker, definitionOf, draftAddressesAnyone, emptyDraft } from '../../../kernel/audience';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

const { t } = useI18n();
const open = ref(false);
const audience = ref(emptyDraft());
const form = reactive({ name: '', itemId: '', effectiveOn: '', keepInSync: true });
const schema = z.object({ name: z.string().trim().min(1).max(150), itemId: z.uuid(), effectiveOn: z.iso.date(), keepInSync: z.boolean() });
const rules = useHuvelaQuery<{ id: string; name: string; effectiveOn: string }[]>('/api/huvela/ui/learning/rules', { isEmpty: data => !data.length });
const catalogue = useHuvelaQuery<{ id: string; title: string | null; state: string }[]>('/api/huvela/ui/learning/catalogue');
const choices = computed(() => (catalogue.data ?? []).flatMap(row => row.state === 'published' && row.title ? [{ label: row.title, value: row.id }] : []));
const save = useHuvelaCommand('POST', '/api/huvela/ui/learning/rules');
let key = '';
function begin() {
  key = crypto.randomUUID();
  Object.assign(form, { name: '', itemId: '', effectiveOn: '', keepInSync: true });
  audience.value = emptyDraft();
  open.value = true;
}
async function submit() {
  if (!draftAddressesAnyone(audience.value)) return;
  const row = await save.run({ name: form.name, target: { kind: 'item', id: form.itemId }, effectiveOn: form.effectiveOn,
    keepInSync: form.keepInSync, audience: definitionOf(audience.value) }, { idempotencyKey: key });
  if (!row) return;
  open.value = false;
  await rules.refresh();
}
</script>

<template>
  <div class="space-y-4">
    <UButton
      :label="t('huvela.learning.delivery.add_rule')"
      @click="begin"
    />
    <HuvelaRegion
      :query="rules"
      :empty="{ icon: 'i-lucide-list-checks', title: t('huvela.learning.screen.empty') }"
    >
      <template #default="{ data }">
        <ul class="divide-y divide-default">
          <li
            v-for="row in data"
            :key="row.id"
            class="min-h-16 py-3"
          >
            <p class="font-medium">
              {{ row.name }}
            </p>
            <time
              :datetime="row.effectiveOn"
              class="text-sm text-muted"
            >{{ row.effectiveOn }}</time>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="open"
      :title="t('huvela.learning.delivery.add_rule')"
      form-id="learning-rule-form"
      :submit-label="t('huvela.learning.delivery.add_rule')"
      :loading="save.pending"
    >
      <UForm
        id="learning-rule-form"
        :state="form"
        :schema="schema"
        class="space-y-4"
        @submit="submit"
      >
        <UFormField
          name="name"
          :label="t('huvela.learning.delivery.name')"
          required
        >
          <UInput
            v-model="form.name"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="itemId"
          :label="t('huvela.learning.delivery.course')"
          required
        >
          <USelect
            v-model="form.itemId"
            :items="choices"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="effectiveOn"
          :label="t('huvela.learning.delivery.effective')"
          required
        >
          <UInput
            v-model="form.effectiveOn"
            type="date"
          />
        </UFormField>
        <USwitch
          v-model="form.keepInSync"
          :label="t('huvela.learning.delivery.sync')"
        />
        <AudiencePicker v-model="audience" />
        <ImansFormError
          v-if="save.message"
          :message="save.message"
        />
      </UForm>
    </ImansFormSlideover>
  </div>
</template>
