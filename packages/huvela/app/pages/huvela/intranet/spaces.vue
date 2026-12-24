<script setup lang="ts">
/**
 * The administrative list of Spaces (`/huvela/intranet/spaces`): name, kind, owners and state of
 * every Space, never their content or members, and the form of a Rule-bound Space. Requests for a
 * new Community are approved or declined here. A table from `@3xl`, one block per Space below it.
 */
import { computed, ref } from 'vue';
import { SpaceForm, type SpaceView, bylineName, spaceName, useSpaces } from '../../../areas/intranet';
import { HuvelaRegion, HuvelaTable, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.spaces' }],
  permission: 'huvela.intranet.spaces_manage',
});

const { t } = useI18n();
const all = useSpaces({ view: 'all' });
const communityAdmin = useHuvelaQuery<{ requests: { id: string; name: string; version: number }[] }>('/api/huvela/ui/intranet/communities/admin', { isEmpty: ({ requests }) => requests.length === 0 });
const decision = useHuvelaCommand<{ id: string; approve: boolean }, { version: number }>('POST', '/api/huvela/ui/intranet/communities/decision');
async function decide(id: string, approve: boolean, version: number) {
  if (await decision.run({ id, approve }, { expectedVersion: version })) await Promise.all([all.refresh(), communityAdmin.refresh()]);
}
const formOpen = ref(false);
const editing = ref<SpaceView | null>(null);
const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.intranet.spaces.fields.name') },
  { accessorKey: 'kind', header: t('huvela.intranet.spaces.fields.kind') },
  { accessorKey: 'owners', header: t('huvela.intranet.spaces.fields.owners') },
  { accessorKey: 'state', header: t('huvela.intranet.spaces.fields.state') },
  { id: 'actions', header: '' },
]);
const owners = (item: SpaceView) => item.owners.map(owner => bylineName(owner, t)).join(', ') || '—';
function open(item: SpaceView | null) {
  editing.value = item;
  formOpen.value = true;
}
async function saved() {
  await all.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-intranet-spaces"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-layout-grid"
        :title="t('huvela.intranet.nav.spaces')"
        :description="t('huvela.intranet.spaces.admin.description')"
      />
    </template>
    <div class="flex flex-col gap-4">
      <UButton
        class="self-start"
        icon="i-lucide-plus"
        :label="t('huvela.intranet.spaces.form.create_title')"
        @click="open(null)"
      />
      <HuvelaRegion :query="all">
        <template #default="{ data }">
          <HuvelaTable
            :data="data.items"
            :caption="t('huvela.intranet.nav.spaces')"
          >
            <template #table>
              <UTable
                :data="[...data.items]"
                :columns="columns"
                :caption="t('huvela.intranet.nav.spaces')"
              >
                <template #name-cell="{ row }">
                  <NuxtLink
                    :to="`/huvela/spaces/${row.original.id}`"
                    class="font-medium text-highlighted hover:underline"
                  >
                    {{ spaceName(row.original, t) }}
                  </NuxtLink>
                </template>
                <template #kind-cell="{ row }">
                  {{ t(`huvela.intranet.spaces.kinds.${row.original.kind}`) }}
                </template>
                <template #owners-cell="{ row }">
                  {{ owners(row.original) }}
                </template>
                <template #state-cell="{ row }">
                  <UBadge
                    variant="subtle"
                    color="neutral"
                    :label="t(`huvela.intranet.spaces.states.${row.original.state}`)"
                  />
                </template>
                <template #actions-cell="{ row }">
                  <UButton
                    v-if="row.original.kind === 'rule_bound'"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-pencil"
                    :label="t('huvela.intranet.spaces.form.edit_title')"
                    @click="open(row.original)"
                  />
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex min-h-16 flex-col gap-1 py-3">
                <NuxtLink
                  :to="`/huvela/spaces/${row.id}`"
                  class="font-medium text-highlighted"
                >
                  {{ spaceName(row, t) }}
                </NuxtLink>
                <span class="text-sm text-muted">{{ t(`huvela.intranet.spaces.kinds.${row.kind}`) }} · {{ owners(row) }} · {{ t(`huvela.intranet.spaces.states.${row.state}`) }}</span>
                <UButton
                  v-if="row.kind === 'rule_bound'"
                  class="self-start"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-pencil"
                  :label="t('huvela.intranet.spaces.form.edit_title')"
                  @click="open(row)"
                />
              </div>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
      <ImansFormError
        v-if="decision.message"
        :message="decision.message"
      />
      <HuvelaRegion :query="communityAdmin">
        <template #default="{ data }">
          <h2 class="font-heading text-lg font-semibold">
            {{ t('huvela.intranet.communities.create') }}
          </h2>
          <ul class="flex flex-col divide-y divide-default">
            <li
              v-for="request in data.requests"
              :key="request.id"
              class="flex min-h-16 flex-wrap items-center gap-2 py-3"
            >
              <strong>{{ request.name }}</strong>
              <UButton
                :label="t('huvela.intranet.communities.approve')"
                :disabled="decision.pending"
                @click="decide(request.id, true, request.version)"
              />
              <UButton
                :label="t('huvela.intranet.communities.decline')"
                color="neutral"
                variant="outline"
                :disabled="decision.pending"
                @click="decide(request.id, false, request.version)"
              />
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </div>
    <SpaceForm
      v-model:open="formOpen"
      :space="editing"
      @saved="saved()"
    />
  </ImansPage>
</template>
