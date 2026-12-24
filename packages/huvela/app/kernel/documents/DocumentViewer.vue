<script setup lang="ts">
/**
 * One Document as its reader sees it: its name, type, expiry and every version, newest first, each
 * opened through a short-lived read link (images may open in a tab; every other file downloads).
 * A rejected draft shows why it was rejected and has no file to open. Works at phone width.
 */
import { computed } from 'vue';
import { type DocumentDetail, documentName, expiryColor, typeLabel, versionColor } from './forms';
import { useOpenVersion } from './queries';

const props = defineProps<{ document: DocumentDetail }>();

const { t } = useI18n();
const format = useImansFormat();
const opener = useOpenVersion();
const label = (key: string) => t(key);
const name = computed(() => documentName(props.document, label));
const inlineable = (mediaType: string) => mediaType.startsWith('image/');
</script>

<template>
  <div class="flex flex-col gap-4">
    <UCard>
      <div class="flex flex-col gap-2">
        <h2 class="font-heading text-lg font-medium text-highlighted">
          {{ name }}
        </h2>
        <p class="text-sm text-muted">
          {{ typeLabel(document.type, label) }}<template v-if="document.personName">
            · {{ document.personName }}
          </template>
        </p>
        <div class="flex flex-wrap gap-2">
          <UBadge
            :label="t(`huvela.documents.states.${document.state}`)"
            :color="document.state === 'issued' ? 'success' : 'info'"
            variant="subtle"
          />
          <UBadge
            v-if="document.expiresOn"
            :label="t(`huvela.documents.expiry.${document.expiry}`, { date: format.date(document.expiresOn) })"
            :color="expiryColor(document.expiry)"
            variant="subtle"
          />
        </div>
      </div>
    </UCard>
    <ImansSectionHeader :title="t('huvela.documents.viewer.versions')" />
    <p
      v-if="opener.failure"
      class="text-sm text-error"
      role="alert"
    >
      {{ t(opener.failure.i18nKey, opener.failure.params) }}
    </p>
    <ul
      role="list"
      class="grid grid-cols-1 gap-3"
    >
      <li
        v-for="version in document.versions"
        :key="version.id"
        class="flex flex-col gap-3 rounded-md border border-default bg-default p-4"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-medium text-highlighted">
            {{ t('huvela.documents.viewer.version', { number: version.number }) }}
          </span>
          <UBadge
            :label="t(`huvela.documents.version_states.${version.state}`)"
            :color="versionColor(version.state)"
            variant="subtle"
          />
          <span class="text-sm text-muted">
            {{ version.fileName }} · {{ format.bytes(version.sizeBytes) }} · {{ format.date(version.createdAt) }}
          </span>
        </div>
        <p
          v-if="version.reason"
          class="text-sm"
        >
          {{ t('huvela.documents.viewer.reason', { reason: version.reason }) }}
        </p>
        <p
          v-if="version.rejectionReason"
          class="text-sm text-error"
        >
          {{ t('huvela.documents.viewer.rejected', { reason: version.rejectionReason }) }}
        </p>
        <div
          v-if="version.state !== 'rejected'"
          class="flex flex-wrap gap-3"
        >
          <UButton
            :label="t('huvela.documents.viewer.download')"
            icon="i-lucide-download"
            color="primary"
            variant="outline"
            :loading="opener.pending === version.id"
            @click="opener.open(version.id)"
          />
          <UButton
            v-if="inlineable(version.mediaType)"
            :label="t('huvela.documents.viewer.view')"
            icon="i-lucide-eye"
            color="neutral"
            variant="outline"
            @click="opener.open(version.id, { inline: true })"
          />
        </div>
      </li>
    </ul>
  </div>
</template>
