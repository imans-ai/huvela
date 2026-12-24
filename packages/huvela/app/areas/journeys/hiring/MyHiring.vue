<script setup lang="ts">
/**
 * "My hiring" (`/huvela/me/hiring`; ADR 0081), phone first: whom it serves comes from the
 * participant facade alone. The first day and what is left; the sections as a path, one section
 * open at a time, with the reason when HR returned one; the documents HR asked for, uploaded from
 * the phone's camera; the documents to sign and where each stands; and whether everything required
 * before the first day is in place, with what is missing. A signed-in person with no hiring in
 * progress reads why the page is empty.
 */
import { computed, ref } from 'vue';
import { DocumentUploadForm, typeLabel } from '../../../kernel/documents';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import ClearanceBadge from './ClearanceBadge.vue';
import HiringCollection from './HiringCollection.vue';
import { useMyHiring } from './queries';
import type { RequestEntry } from './types';

const { t } = useI18n();
const format = useTimeFormat();
const label = (key: string) => t(key);
const mine = useMyHiring();

const uploading = ref<RequestEntry | null>(null);
const uploadOpen = computed({
  get: () => uploading.value !== null,
  set: (value: boolean) => {
    if (!value) uploading.value = null;
  },
});

const KIT_ICONS = { pending: 'i-lucide-pen-line', complete: 'i-lucide-file-check', superseded: 'i-lucide-file-clock', void: 'i-lucide-file-x' } as const;

async function refresh(): Promise<void> {
  await mine.refresh();
}
</script>

<template>
  <HuvelaRegion
    :query="mine"
    :empty="{ icon: 'i-lucide-user-round-check', title: t('huvela.journeys.hiring.mine.empty_title'), description: t('huvela.journeys.hiring.mine.empty_description') }"
  >
    <template #default="{ data: view }">
      <div
        v-if="view.participant"
        class="@container flex flex-col gap-6"
      >
        <div class="flex flex-col gap-2">
          <p
            v-if="view.start"
            class="text-base text-highlighted"
          >
            {{ t('huvela.journeys.hiring.mine.starts_on', { date: format.date(view.start) }) }}
          </p>
          <ClearanceBadge
            v-if="view.clearance"
            :state="view.clearance.state"
            :clearance="view.clearance"
            detailed
          />
        </div>

        <section class="flex flex-col gap-3">
          <h2 class="font-heading text-base font-medium text-highlighted">
            {{ t('huvela.journeys.hiring.mine.sections_title') }}
          </h2>
          <HiringCollection
            :case-id="view.participant.caseId"
            :sections="view.sections"
            mode="participant"
            :editable="view.state !== 'formalized'"
            @saved="refresh"
          />
        </section>

        <section
          v-if="view.requests.length > 0"
          class="flex flex-col gap-3"
        >
          <h2 class="font-heading text-base font-medium text-highlighted">
            {{ t('huvela.journeys.hiring.mine.requests_title') }}
          </h2>
          <ul
            role="list"
            class="flex flex-col divide-y divide-default"
          >
            <li
              v-for="request in view.requests"
              :key="request.id"
              class="flex min-h-16 flex-col gap-2 py-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
            >
              <span class="flex flex-col gap-1">
                <span class="text-default">{{ typeLabel(request.type, label) }}</span>
                <span class="text-sm text-muted">{{ t('huvela.journeys.hiring.requests.due', { date: format.date(request.dueOn) }) }}</span>
              </span>
              <UButton
                icon="i-lucide-camera"
                :label="t('huvela.journeys.hiring.mine.upload')"
                class="self-start"
                @click="uploading = request"
              />
            </li>
          </ul>
          <DocumentUploadForm
            v-model:open="uploadOpen"
            :request-id="uploading?.id"
            :expected-version="uploading?.version"
            @saved="refresh"
          />
        </section>

        <section
          v-if="view.kit.length > 0"
          class="flex flex-col gap-3"
        >
          <h2 class="font-heading text-base font-medium text-highlighted">
            {{ t('huvela.journeys.hiring.mine.kit_title') }}
          </h2>
          <ul
            role="list"
            class="flex flex-col divide-y divide-default"
          >
            <li
              v-for="document in view.kit"
              :key="document.id"
              class="flex min-h-16 items-center gap-3 py-3"
            >
              <UIcon
                :name="KIT_ICONS[document.state]"
                class="size-5 shrink-0 text-muted"
              />
              <span class="flex flex-col gap-1">
                <span class="text-default">{{ t(document.labelKey) }}</span>
                <span class="text-sm text-muted">
                  {{ document.state === 'complete'
                    ? t('huvela.journeys.hiring.mine.kit_signed')
                    : document.myRequestId ? t('huvela.journeys.hiring.mine.kit_to_sign') : t('huvela.journeys.hiring.participant_states.waiting_on_employer') }}
                </span>
              </span>
            </li>
          </ul>
          <p class="text-sm text-muted">
            {{ t('huvela.journeys.hiring.mine.kit_paper') }}
          </p>
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
