<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { StageTrack, useStageTrackCopy, type Stage } from '../../../kernel/visual';

interface Meeting { id: string; on: string; topics: string[]; minutesId: string | null; acknowledgementCount: number }
interface Election { id: string; calendar: Record<string, string>; resultOn: string | null }
interface Term { id: string; establishmentName: string; from: string; until: string; sizing: { kind: string; holders: number; substitutes: number }; meetings: Meeting[]; election: Election | null }
const props = defineProps<{ electionId?: string; meetingId?: string }>();
const { t } = useI18n();
const copy = useStageTrackCopy(() => t('huvela.safetyCommittee.election'));
const list = useHuvelaQuery<Term[]>('/api/huvela/ui/safety/committee', { isEmpty: rows => !rows.length });
const stages = (election: Election): Stage[] => Object.entries(election.calendar).sort((a, b) => a[1].localeCompare(b[1])).map(([id, dueOn]) => ({
  id, dueOn, label: t(`huvela.safetyCommittee.steps.${id}`), state: election.resultOn && id !== 'takesOffice' ? 'done' : 'waiting',
}));
const visible = (rows: Term[]) => rows.filter(row => props.electionId ? row.election?.id === props.electionId : !props.meetingId || row.meetings.some(meeting => meeting.id === props.meetingId));
</script>

<template>
  <HuvelaRegion :query="list">
    <template #default="{ data }">
      <div class="grid gap-6">
        <p v-if="!visible(data).length">
          {{ t('huvela.safetyCommittee.unavailable') }}
        </p>
        <section
          v-for="term in visible(data)"
          :key="term.id"
          class="grid gap-3"
        >
          <h2>{{ term.establishmentName }}</h2>
          <p>{{ t(`huvela.safetyCommittee.kinds.${term.sizing.kind}`) }} · {{ term.from }} – {{ term.until }}</p>
          <template v-if="term.election && !meetingId">
            <StageTrack
              v-if="electionId"
              :stages="stages(term.election)"
              :copy="copy"
            />
            <UButton
              v-else
              :to="`/huvela/safety/committee/elections/${term.election.id}`"
              variant="link"
            >
              {{ t('huvela.safetyCommittee.election') }}
            </UButton>
          </template>
          <ul
            v-if="!electionId"
            class="grid gap-2"
          >
            <li
              v-for="meeting in term.meetings.filter((row) => !meetingId || row.id === meetingId)"
              :key="meeting.id"
            >
              <UButton
                v-if="!meetingId"
                :to="`/huvela/safety/committee/meetings/${meeting.id}`"
                variant="link"
              >
                {{ meeting.on }}
              </UButton>
              <template v-else>
                <h3>{{ meeting.on }}</h3>
                <p
                  v-for="topic in meeting.topics"
                  :key="topic"
                >
                  {{ t(`huvela.safetyCommittee.topics.${topic}`, topic) }}
                </p>
                <p>{{ t('huvela.safetyCommittee.acknowledgements', { count: meeting.acknowledgementCount }) }}</p>
              </template>
            </li>
          </ul>
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
