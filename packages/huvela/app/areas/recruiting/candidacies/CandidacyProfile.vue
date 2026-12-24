<script setup lang="ts">
/**
 * The Talent Profile section of the candidate record: the professional content every member of the
 * team reads, the tags recruiters read, and the CV for whoever the server shows it to (recruiters,
 * and the rest of the team once the identity is revealed). A recruiter who runs the selection edits
 * it.
 */
import { ref } from 'vue';
import { useOpenVersion } from '../../../kernel/documents';
import { HuvelaRegion } from '../../../kernel/screens';
import TalentProfileForm from './TalentProfileForm.vue';
import { useTalentProfile } from './queries';

const props = defineProps<{ personId: string; canEdit: boolean; cvVisible: boolean }>();

const { t } = useI18n();
const profile = useTalentProfile(() => props.personId);
const cv = useOpenVersion();
const open = ref(false);
</script>

<template>
  <section class="flex flex-col gap-2">
    <ImansSectionHeader :title="t('huvela.recruiting.talent.section.title')">
      <template #actions>
        <UButton
          v-if="canEdit && profile.data"
          color="neutral"
          variant="outline"
          icon="i-lucide-pencil"
          :label="t('huvela.recruiting.talent.section.edit')"
          @click="open = true"
        />
      </template>
    </ImansSectionHeader>
    <HuvelaRegion :query="profile">
      <template #default="{ data }">
        <div class="flex flex-col gap-3">
          <p
            v-if="data.headline"
            class="font-medium text-highlighted"
          >
            {{ data.headline }}
          </p>
          <p
            v-if="data.summary"
            class="text-sm"
          >
            {{ data.summary }}
          </p>
          <ul
            v-if="data.experience.length > 0"
            class="flex flex-col gap-1"
          >
            <li
              v-for="(entry, index) in data.experience"
              :key="index"
              class="text-sm"
            >
              <span class="font-medium">{{ entry.title }}</span>
              <span v-if="entry.organization"> · {{ entry.organization }}</span>
              <span class="text-muted"> · {{ entry.from ?? '—' }} – {{ entry.to ?? t('huvela.recruiting.talent.section.current') }}</span>
            </li>
          </ul>
          <p
            v-if="data.languages.length > 0"
            class="text-sm"
          >
            {{ data.languages.map(entry => `${entry.language} (${t(`huvela.recruiting.talent.levels.${entry.level}`)})`).join(', ') }}
          </p>
          <div
            v-if="data.tags && data.tags.length > 0"
            class="flex flex-wrap gap-1"
          >
            <UBadge
              v-for="tag in data.tags"
              :key="tag"
              color="neutral"
              variant="subtle"
              :label="t(`huvela.recruiting.talent.tags.${tag}`)"
            />
          </div>
          <p
            v-if="!data.headline && !data.summary && data.experience.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.recruiting.talent.section.empty') }}
          </p>
          <div>
            <UButton
              v-if="data.cv && data.cv.versionId"
              color="neutral"
              variant="outline"
              icon="i-lucide-file-text"
              :label="t('huvela.recruiting.talent.section.open_cv', { file: data.cv.fileName ?? '' })"
              :loading="cv.pending === data.cv.versionId"
              @click="cv.open(data.cv?.versionId ?? '')"
            />
            <span
              v-else-if="!cvVisible"
              class="text-sm text-muted"
            >{{ t('huvela.recruiting.talent.section.cv_hidden') }}</span>
          </div>
        </div>
        <TalentProfileForm
          v-model:open="open"
          :profile="data"
          @saved="profile.refresh()"
        />
      </template>
    </HuvelaRegion>
  </section>
</template>
