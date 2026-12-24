<script setup lang="ts">
/**
 * Settings → Policy documents: the texts the employer publishes to the people on a member list,
 * each with the version in force and how much of its member list accepted that version. An owner
 * creates a policy with its member list (people by name, or a saved Audience); every person on it
 * is asked to accept it.
 */
import { computed, ref } from 'vue';
import { PolicyForm, type PolicyView, acceptedShare, usePolicies } from '../../../../kernel/documents';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.acceptance.nav.policies' }],
  permission: 'huvela.policies.publish',
});

const { t } = useI18n();
const format = useImansFormat();
const policies = usePolicies();
const formOpen = ref(false);

const columns = computed(() => [
  { accessorKey: 'title', header: t('huvela.acceptance.policies.columns.title') },
  { accessorKey: 'level', header: t('huvela.acceptance.policies.columns.level') },
  { accessorKey: 'versionNumber', header: t('huvela.acceptance.policies.columns.version') },
  { accessorKey: 'accepted', header: t('huvela.acceptance.policies.columns.accepted') },
  { id: 'actions', header: '' },
]);

function saved(policy: PolicyView) {
  void navigateTo(`/huvela/settings/document-policies/${policy.id}`);
}
</script>

<template>
  <ImansPage
    id="huvela-document-policies"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-scroll-text"
        :title="t('huvela.acceptance.nav.policies')"
        :description="t('huvela.acceptance.policies.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <template #actions>
          <UButton
            :label="t('huvela.acceptance.policies.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="formOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="policies"
      :empty="{ icon: 'i-lucide-scroll-text', title: t('huvela.acceptance.policies.empty.title'), description: t('huvela.acceptance.policies.empty.description') }"
    >
      <template #default="{ data }">
        <UTable
          :data="[...data]"
          :columns="columns"
          :caption="t('huvela.acceptance.nav.policies')"
        >
          <template #title-cell="{ row }">
            <span class="font-medium text-highlighted">
              {{ row.original.title }}
            </span>
          </template>
          <template #level-cell="{ row }">
            {{ t(`huvela.acceptance.levels.${row.original.level}`) }}
          </template>
          <template #versionNumber-cell="{ row }">
            {{ t('huvela.acceptance.policies.version', { number: row.original.versionNumber }) }}<template v-if="row.original.publishedAt">
              · {{ format.date(row.original.publishedAt) }}
            </template>
          </template>
          <template #accepted-cell="{ row }">
            {{ t('huvela.acceptance.policies.accepted', { accepted: row.original.accepted, members: row.original.members, share: acceptedShare(row.original) }) }}
          </template>
          <template #actions-cell="{ row }">
            <div class="flex justify-end">
              <UButton
                :label="t('huvela.acceptance.policies.details')"
                :aria-label="t('huvela.acceptance.policies.details_named', { name: row.original.title })"
                :to="`/huvela/settings/document-policies/${row.original.id}`"
                color="neutral"
                variant="outline"
              />
            </div>
          </template>
        </UTable>
      </template>
    </HuvelaRegion>
    <PolicyForm
      v-model:open="formOpen"
      mode="create"
      @saved="saved"
    />
  </ImansPage>
</template>
