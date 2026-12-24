<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

interface View {
  title: string | null;
  enrolled: number;
  completed: number;
  noShow: number;
  minutes: number;
  reactions: { versionId: string; number: number; state: string; mean?: number | null }[];
  application: { upcoming: number; due: number; opened: number };
  result: { intendedOutcome: string; note: string } | null;
}
const { t, n } = useI18n();
const k = 'huvela.learningEffectiveness';
const selection = ref<string>();
const catalogue = useHuvelaQuery<{ id: string; title: string | null; state: string }[]>('/api/huvela/ui/learning/catalogue');
const items = computed(() => (catalogue.data ?? []).flatMap(row => row.title && row.state === 'published' ? [{ value: row.id, label: row.title }] : []));
const view = useHuvelaQuery<View>('/api/huvela/ui/learning/effectiveness', { query: () => ({ itemId: selection.value }) });
const close = useHuvelaCommand<{ itemVersionId: string }, unknown>('POST', '/api/huvela/ui/learning/close-reaction');
const confirm = useImansConfirm();
async function closeReaction(itemVersionId: string) {
  if (!await confirm({ title: t(`${k}.close`), description: t(`${k}.confirmClose`) })) return;
  await close.run({ itemVersionId });
  if (!close.message) await view.refresh();
}
</script>

<template>
  <div class="space-y-4">
    <UFormField :label="t(`${k}.choose`)">
      <USelectMenu
        v-model="selection"
        :items="items"
        value-key="value"
        :placeholder="t(`${k}.choose`)"
      />
    </UFormField>
    <HuvelaRegion
      v-if="selection"
      :query="view"
      :empty="{ icon: 'i-lucide-chart-column', title: t(`${k}.empty`) }"
    >
      <template #default="{ data }">
        <div class="space-y-4">
          <ImansSectionHeader :title="data.title ?? t(`${k}.title`)" />
          <dl class="grid gap-3 @3xl:grid-cols-2">
            <div
              v-for="field in (['enrolled', 'completed', 'noShow', 'minutes'] as const)"
              :key="field"
            >
              <dt>{{ t(`${k}.${field}`) }}</dt>
              <dd>{{ n(data[field]) }}</dd>
            </div>
          </dl>
          <ImansSectionHeader :title="t(`${k}.reaction`)" />
          <ul class="space-y-2">
            <li
              v-for="reaction in data.reactions"
              :key="reaction.versionId"
              class="space-y-2"
            >
              <p>{{ t('huvela.learningPaths.version', { number: reaction.number }) }} · {{ t(`${k}.state.${reaction.state}`) }}</p>
              <UButton
                v-if="reaction.state === 'collecting'"
                :label="t(`${k}.close`)"
                :loading="close.pending"
                @click="closeReaction(reaction.versionId)"
              />
              <p v-if="reaction.state === 'released'">
                {{ t(`${k}.usefulness`) }}: {{ typeof reaction.mean === 'number' ? n(reaction.mean) : t(`${k}.state.suppressed`) }}
              </p>
            </li>
          </ul>
          <ImansFormError
            v-if="close.message"
            :message="close.message"
          />
          <ImansSectionHeader :title="t(`${k}.application`)" />
          <dl class="grid gap-3 @3xl:grid-cols-3">
            <div
              v-for="field in (['upcoming', 'due', 'opened'] as const)"
              :key="field"
            >
              <dt>{{ t(`${k}.${field}`) }}</dt>
              <dd>{{ n(data.application[field]) }}</dd>
            </div>
          </dl>
          <template v-if="data.result">
            <ImansSectionHeader :title="t(`${k}.result`)" />
            <p>{{ data.result.intendedOutcome }}</p>
            <p>{{ data.result.note }}</p>
          </template>
          <p class="text-muted">
            {{ t(`${k}.interpretation`) }}
          </p>
        </div>
      </template>
    </HuvelaRegion>
  </div>
</template>
