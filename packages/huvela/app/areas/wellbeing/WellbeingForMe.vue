<script setup lang="ts">
import { HuvelaRegion } from '../../kernel/screens';
import { type Enrolment, type Programme, useWellbeingCommand, useWellbeingList } from './queries';

const { t } = useI18n();
const programmes = useWellbeingList<Programme>('programmes');
const enrolments = useWellbeingList<Enrolment>('enrolments');
const enrol = useWellbeingCommand<{ programmeId: string }>('enrol');
const withdraw = useWellbeingCommand<{ programmeId: string }>('withdraw');
const access = useImansSession();
const empty = { icon: 'i-lucide-heart-pulse', title: t('huvela.wellbeing.empty') };
const active = (id: string) => enrolments.data?.some(entry => entry.programmeId === id && entry.state !== 'withdrawn');

async function change(command: typeof enrol, programmeId: string) {
  if (await command.run({ programmeId })) await enrolments.refresh();
}
</script>

<template>
  <HuvelaRegion
    :query="programmes"
    :empty="empty"
  >
    <template #default="{ data }">
      <div class="space-y-4">
        <UCard
          v-for="item in data"
          :key="item.id"
        >
          <ImansSectionHeader
            :title="item.title"
            :description="t(`huvela.wellbeing.categories.${item.category}`)"
          />
          <p class="my-3 whitespace-pre-wrap">
            {{ item.description }}
          </p>
          <p
            v-if="item.kind === 'confidential_service'"
            class="mb-3 text-muted"
          >
            {{ t('huvela.wellbeing.confidential') }}
          </p>
          <UButton
            v-if="item.link"
            :href="item.link"
            target="_blank"
            rel="noopener noreferrer"
            referrerpolicy="no-referrer"
            external
            class="min-h-16"
          >
            {{ t('huvela.wellbeing.provider_link') }}
          </UButton>
          <UButton
            v-if="item.kind === 'enrolment' && !active(item.id) && enrolments.data !== undefined"
            class="min-h-16"
            :loading="enrol.pending"
            @click="change(enrol, item.id)"
          >
            {{ t('huvela.wellbeing.enrol') }}
          </UButton>
        </UCard>
      </div>
    </template>
  </HuvelaRegion>
  <UButton
    v-if="access.can('huvela.self.use')"
    to="/huvela/me/questionnaires"
    variant="link"
  >
    {{ t('huvela.wellbeing.questionnaires') }}
  </UButton>
  <ImansSectionHeader
    class="mt-6"
    :title="t('huvela.wellbeing.my_enrolments')"
  />
  <ImansFormError
    v-if="enrol.message || withdraw.message"
    :message="enrol.message || withdraw.message || ''"
  />
  <HuvelaRegion
    :query="enrolments"
    :empty="{ icon: 'i-lucide-list', title: t('huvela.wellbeing.no_enrolments') }"
  >
    <template #default="{ data }">
      <ul class="space-y-3">
        <li
          v-for="entry in data"
          :key="entry.id"
          class="space-y-1"
        >
          <p>{{ entry.title }} · {{ t(`huvela.wellbeing.states.${entry.state}`) }}</p>
          <UButton
            v-if="entry.state !== 'withdrawn'"
            variant="outline"
            class="min-h-16"
            :loading="withdraw.pending"
            @click="change(withdraw, entry.programmeId)"
          >
            {{ t('huvela.wellbeing.withdraw') }}
          </UButton>
        </li>
      </ul>
    </template>
  </HuvelaRegion>
</template>
