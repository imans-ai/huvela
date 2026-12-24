<script setup lang="ts">
import { ref, watch } from 'vue';
import { useAccess } from '../../../kernel/access';
import { HuvelaRegion } from '../../../kernel/screens';
import ExplorerResults from './ExplorerResults.vue';
import { copy, useConfirmView, useDeleteView, useExplorerOptions, useSavedView, useShareView } from './queries';

const props = defineProps<{ id: string }>();
const query = useSavedView(() => props.id);
const options = useExplorerOptions();
const confirmVersion = useConfirmView(() => props.id);
const remove = useDeleteView(() => props.id);
const share = useShareView(() => props.id);
const { t } = useI18n();
const { mayUse } = useAccess();
const people = ref('');
const profiles = ref('');
const deleting = ref(false);
const split = (value: string) => value.split(',').map(item => item.trim()).filter(Boolean);
watch(() => query.data, (data) => {
  people.value = data?.shares.filter(({ kind }) => kind === 'person').map(({ target }) => target).join(', ') ?? '';
  profiles.value = data?.shares.filter(({ kind }) => kind === 'profile').map(({ target }) => target).join(', ') ?? '';
}, { immediate: true });
async function saveSharing(version: number) {
  const targets = [
    ...split(people.value).map(target => ({ kind: 'person' as const, target })),
    ...split(profiles.value).map(target => ({ kind: 'profile' as const, target })),
  ];
  if (await share.run({ targets }, { expectedVersion: version })) await query.refresh();
}
async function review(definitions: Record<string, number>, version: number) {
  if (await confirmVersion.run({ definitions }, { expectedVersion: version })) await query.refresh();
}
async function removeView(version: number) {
  if (await remove.run({}, { expectedVersion: version })) await navigateTo('/huvela/insights/views');
}
</script>

<template>
  <HuvelaRegion :query="query">
    <template #default="{ data }">
      <div class="flex flex-col gap-5">
        <ImansSectionHeader
          :title="data.title"
          :description="t(`${copy}.states.${data.state}`)"
        />
        <UAlert
          v-if="data.state !== 'ok'"
          color="warning"
          :description="t(`${copy}.${data.state}`)"
        />
        <UAlert
          v-if="data.errorKey"
          color="error"
          :description="t(data.errorKey)"
        />
        <template v-if="data.state === 'needs_review'">
          <ul>
            <li
              v-for="(version, metric) in data.definitions"
              :key="metric"
            >
              {{ options.data?.metrics.find(item => item.code === metric) ? t(options.data.metrics.find(item => item.code === metric)!.labelKey) : metric }}:
              {{ data.pinnedDefinitions[metric] }} → {{ version }}
            </li>
          </ul>
          <UButton
            v-if="data.owned"
            class="self-start"
            :loading="confirmVersion.pending"
            @click="review(data.definitions, data.version)"
          >
            {{ t(`${copy}.confirm`) }}
          </UButton>
        </template>
        <ExplorerResults
          v-if="data.evaluation"
          :result="data.evaluation"
          :labels="{ legal_entity: options.data?.legalEntities ?? [], establishment: options.data?.establishments ?? [], unit: options.data?.units ?? [] }"
        />
        <div
          v-if="data.owned && mayUse('huvela.insights.views_share')"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader
            :title="t(`${copy}.share`)"
            :description="t(`${copy}.share_intro`)"
          />
          <UFormField :label="t(`${copy}.people`)">
            <UInput
              v-model="people"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t(`${copy}.profiles`)">
            <UInput
              v-model="profiles"
              class="w-full"
            />
          </UFormField>
          <UButton
            variant="outline"
            class="self-start"
            :loading="share.pending"
            @click="saveSharing(data.version)"
          >
            {{ t(`${copy}.share`) }}
          </UButton>
        </div>
        <div
          v-if="data.owned"
          class="flex flex-wrap gap-2"
        >
          <UButton
            v-if="!deleting"
            color="error"
            variant="outline"
            @click="deleting = true"
          >
            {{ t(`${copy}.delete`) }}
          </UButton>
          <template v-else>
            <UButton
              color="error"
              :loading="remove.pending"
              @click="removeView(data.version)"
            >
              {{ t(`${copy}.delete_confirm`) }}
            </UButton>
            <UButton
              color="neutral"
              variant="ghost"
              @click="deleting = false"
            >
              {{ t(`${copy}.cancel`) }}
            </UButton>
          </template>
        </div>
        <ImansFormError
          v-if="confirmVersion.message || share.message || remove.message"
          :message="confirmVersion.message ?? share.message ?? remove.message"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
