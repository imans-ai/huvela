<script setup lang="ts">
import { useFiling } from '../../../../areas/obligations';
import { HuvelaRegion } from '../../../../kernel/screens';
/**
 * One Filing Requirement (`/huvela/obligations/filings/[id]`).
 */
definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.administration' }, { labelKey: 'huvela.obligations.nav.filings', to: '/huvela/obligations/filings' }, { labelKey: 'huvela.obligations.nav.filing' }],
  permission: 'huvela.obligations.view',
});

const { t } = useI18n();
const route = useRoute();
const query = useFiling(() => String(route.params.id ?? ''));
</script>

<template>
  <ImansPage
    id="huvela-obligations-filing"
    width="full"
  >
    <HuvelaRegion :query="query">
      <template #default="{ data }">
        <div
          v-if="data?.filing"
          class="space-y-4"
        >
          <h2>{{ data.labelKey ? t(data.labelKey) : data.name }}</h2>
          <p>{{ t('huvela.obligations.filing_flow.notice_only') }}</p>
          <ol class="space-y-2">
            <li
              v-for="stage in [data.filing.preparation, data.filing.dispatch, data.filing.authority]"
              :key="stage"
            >
              {{ t(`huvela.obligations.filing_flow.${stage}`) }}
            </li>
          </ol>
          <section
            v-for="revision in data.revisions"
            :key="revision.id"
          >
            <h3>{{ t('huvela.obligations.filing_flow.revision', { number: revision.number }) }}</h3>
            <dl>
              <div
                v-for="field in revision.fields"
                :key="field.field"
              >
                <dt>{{ t(field.labelKey) }}</dt>
                <dd>{{ field.value ?? '—' }}</dd>
              </div>
            </dl>
          </section>
          <ul>
            <li
              v-for="response in data.responses"
              :key="response.id"
            >
              {{ response.respondedOn }} · {{ t(`huvela.obligations.filing_flow.${response.outcome}`) }}
            </li>
          </ul>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
