<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import { type AudienceDescription, AudiencePicker, definitionOf, draftAddressesAnyone, draftOf, emptyDraft } from '../../../kernel/audience';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { BulletinView } from './types';

type Surface = BulletinView['surface'];
type Kind = BulletinView['kind'];
interface Setting {
  id: string;
  version: number;
  surface: Surface;
  key: string;
  kind: Kind;
  from: string;
  until: string;
  texts: BulletinView['texts'];
  audience: AudienceDescription;
}
const prefix = 'huvela.services.team.bulletin';
const { t } = useI18n();
const formId = useId();
const locales = ['pt-br', 'en', 'es'] as const;
const surfaces = computed(() => (['catalog', 'desk', 'service'] as const).map(value => ({ value, label: t(`${prefix}.${value}`) })));
const kinds = computed(() => (['info', 'disruption'] as const).map(value => ({ value, label: t(`${prefix}.${value}`) })));
const rows = useHuvelaQuery<{ items: readonly Setting[] }>('/api/huvela/ui/services/bulletin-settings');
const save = useHuvelaCommand<{ surface: Surface; key?: string; kind: Kind; from: string; until: string; texts: BulletinView['texts']; audience: ReturnType<typeof definitionOf> }, { version: number }>('PUT', '/api/huvela/ui/services/bulletin');
const open = ref(false);
const editing = ref<Setting | null>(null);
const surface = ref<Surface>('catalog');
const key = ref('');
const kind = ref<Kind>('info');
const from = ref('');
const until = ref('');
const texts = ref({ 'pt-br': '', 'en': '', 'es': '' });
const audience = ref(emptyDraft());
const showAudienceError = ref(false);

function edit(item: Setting | null) {
  editing.value = item;
  surface.value = item?.surface ?? 'catalog';
  key.value = item?.key ?? '';
  kind.value = item?.kind ?? 'info';
  from.value = item?.from ?? '';
  until.value = item?.until ?? '';
  texts.value = { 'pt-br': item?.texts['pt-br'] ?? '', 'en': item?.texts.en ?? '', 'es': item?.texts.es ?? '' };
  audience.value = item ? draftOf(item.audience) : emptyDraft();
  showAudienceError.value = false;
  open.value = true;
}

async function submit() {
  showAudienceError.value = !draftAddressesAnyone(audience.value);
  if (showAudienceError.value) return;
  const saved = await save.run({ surface: surface.value, ...(surface.value === 'catalog' ? {} : { key: key.value.trim() }), kind: kind.value, from: from.value, until: until.value, texts: texts.value, audience: definitionOf(audience.value) }, { expectedVersion: editing.value?.version ?? 0 });
  if (!saved) return;
  open.value = false;
  await rows.refresh();
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <UButton
      class="self-start"
      :label="t(`${prefix}.add`)"
      @click="edit(null)"
    />
    <HuvelaRegion :query="rows">
      <template #default="{ data }">
        <ul>
          <li
            v-for="item in data.items"
            :key="item.id"
            class="border-b border-default"
          >
            <UButton
              class="min-h-16"
              color="neutral"
              variant="ghost"
              @click="edit(item)"
            >
              {{ t(`${prefix}.${item.surface}`) }}<template v-if="item.key">
                · {{ item.key }}
              </template>
              · {{ t(`${prefix}.${item.kind}`) }}
            </UButton>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="open"
      :title="t(`${prefix}.title`)"
      :form-id="formId"
      :submit-label="t('huvela.services.team.save')"
      :loading="save.pending"
    >
      <form
        :id="formId"
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <ImansFormError
          v-if="save.message"
          :message="save.message"
        />
        <UFormField :label="t(`${prefix}.surface`)">
          <USelect
            v-model="surface"
            :disabled="!!editing"
            :items="surfaces"
            class="w-full"
          />
        </UFormField>
        <UFormField
          v-if="surface !== 'catalog'"
          :label="t(`${prefix}.key`)"
          required
        >
          <UInput
            v-model="key"
            :disabled="!!editing"
            class="w-full"
            required
          />
        </UFormField>
        <UFormField :label="t(`${prefix}.kind`)">
          <USelect
            v-model="kind"
            :items="kinds"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="t(`${prefix}.from`)"
          required
        >
          <UInput
            v-model="from"
            type="date"
            required
          />
        </UFormField>
        <UFormField
          :label="t(`${prefix}.until`)"
          required
        >
          <UInput
            v-model="until"
            type="date"
            required
          />
        </UFormField>
        <UFormField
          v-for="code in locales"
          :key="code"
          :label="t(`${prefix}.text_${code}`)"
        >
          <UTextarea
            v-model="texts[code]"
            :maxlength="200"
            class="w-full"
          />
        </UFormField>
        <AudiencePicker v-model="audience" />
        <ImansFormError
          v-if="showAudienceError"
          :message="t(`${prefix}.audience_needed`)"
        />
      </form>
    </ImansFormSlideover>
  </div>
</template>
