<script setup lang="ts">
/**
 * The Documents tab of the Person Record, and the documents of "My record": for each relationship
 * the documents it needs with their state (missing, waiting for review, expiring, held outside
 * Huvela…), then every Document the viewer may see (the `documents` kernel's list). Requirements of
 * types whose Data Class the viewer may not read are not shown at all.
 *
 * HR asks for everything still missing in one action (each request gives the person a Task) and
 * reviews an upload from its row; a Document opens in a side panel. The person sees their own
 * requirements and opens their Documents on "My documents". Props and events as every Record tab.
 */
import { computed, ref } from 'vue';
import { HuvelaRecordsOnlyNotice } from '../../../../kernel/country';
import { DocumentList, DocumentViewer, useDocument } from '../../../../kernel/documents';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useStructureChoices } from '../../../../kernel/structure';
import type { PersonRecord } from '../../identity/persons/types';
import RequirementList from './RequirementList.vue';
import ReviewForm from './ReviewForm.vue';
import { usePersonRequirements, useRequestMissingDocuments } from './queries';
import { DOCUMENTS_TAB, type RequirementStatus } from './types';

const props = defineProps<{ record: PersonRecord }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const session = useImansSession();
const KEY = 'huvela.people.requirements_documents';
const personId = computed(() => props.record.person.id);
const self = computed(() => props.record.self);
const mayManage = computed(() => session.can('huvela.people.manage') && !self.value);

const requirements = usePersonRequirements(() => (self.value ? null : personId.value));
const choices = useStructureChoices();
const entityName = (id: string) => choices.data?.legalEntities.find(item => item.id === id)?.name ?? '';

const requestingFor = ref('');
const requestMissing = useRequestMissingDocuments(requestingFor);
const notice = ref<string | null>(null);
async function askForMissing(relationshipId: string) {
  requestingFor.value = relationshipId;
  notice.value = null;
  const result = await requestMissing.run({ relationshipId });
  if (!result) return;
  notice.value = t(`${KEY}.tab.requested`, { count: result.opened }, result.opened);
  await requirements.refresh();
  emit('changed');
}

const reviewing = ref<string | null>(null);
const reviewOpen = ref(false);
function onReview(status: RequirementStatus) {
  reviewing.value = status.documentId;
  reviewOpen.value = true;
}
async function onReviewed() {
  await requirements.refresh();
  emit('changed');
}

const linkTo = (document: { id: string }) => (self.value
  ? `/huvela/me/documents/${document.id}`
  : `/huvela/people/${personId.value}?tab=${DOCUMENTS_TAB}&document=${document.id}`);
const openDocumentId = computed(() => (typeof route.query.document === 'string' ? route.query.document : ''));
const viewerOpen = computed({
  get: () => !self.value && openDocumentId.value !== '',
  set: (value: boolean) => {
    if (!value) void router.replace({ query: { ...route.query, document: undefined } });
  },
});
const openDocument = useDocument(openDocumentId);
</script>

<template>
  <div class="flex flex-col gap-6">
    <ImansSectionHeader
      :title="t(`${KEY}.tab.title`)"
      :description="t(self ? `${KEY}.tab.description_self` : `${KEY}.tab.description`)"
    />
    <HuvelaRegion
      :query="requirements"
      :empty="{ icon: 'i-lucide-file-check', title: t(`${KEY}.tab.empty.title`), description: t(`${KEY}.tab.empty.description`) }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <section
            v-for="relationship in data.relationships"
            :key="relationship.relationshipId"
            class="flex flex-col gap-3"
          >
            <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-center @3xl:justify-between">
              <h3 class="font-heading text-base font-medium text-highlighted">
                {{ entityName(relationship.legalEntityId) || t(`${KEY}.tab.relationship`) }}
              </h3>
              <UButton
                v-if="mayManage"
                :label="t(`${KEY}.tab.request_missing`)"
                icon="i-lucide-send"
                color="neutral"
                variant="outline"
                :loading="requestMissing.pending && requestingFor === relationship.relationshipId"
                @click="askForMissing(relationship.relationshipId)"
              />
            </div>
            <HuvelaRecordsOnlyNotice
              v-if="relationship.recordsOnly"
              level="partial"
              :notes="['huvela.pack.generic.people.notes.requirements_records_only']"
            />
            <RequirementList
              :statuses="relationship.statuses"
              :may-review="mayManage"
              @review="onReview"
            />
          </section>
          <p
            v-if="notice"
            class="text-sm text-muted"
            role="status"
          >
            {{ notice }}
          </p>
          <p
            v-if="requestMissing.message"
            class="text-sm text-error"
            role="alert"
          >
            {{ requestMissing.message }}
          </p>
        </div>
      </template>
    </HuvelaRegion>
    <section class="flex flex-col gap-3">
      <h3 class="font-heading text-base font-medium text-highlighted">
        {{ t(`${KEY}.tab.documents`) }}
      </h3>
      <DocumentList
        :subject="{ personId }"
        :link-to="linkTo"
      />
    </section>
    <ReviewForm
      v-model:open="reviewOpen"
      :document-id="reviewing"
      @saved="onReviewed"
    />
    <USlideover
      v-model:open="viewerOpen"
      :title="t(`${KEY}.tab.document`)"
    >
      <template #body>
        <HuvelaRegion :query="openDocument">
          <template #default="{ data: document }">
            <DocumentViewer :document="document" />
          </template>
        </HuvelaRegion>
      </template>
    </USlideover>
  </div>
</template>
