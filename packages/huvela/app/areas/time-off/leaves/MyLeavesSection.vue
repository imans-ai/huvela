<script setup lang="ts">
/**
 * For me › My time off, the leaves part: the person's own sickness and parental absences of the
 * last months, whether a certificate is still awaited, the certificates they sent and how their
 * review went, and their protections. A list of large rows, no tables. "Tell us you are away sick"
 * opens the phone page that sends a certificate. Embedded by the For me page of the requests group;
 * also shown on the certificate page.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { useMyLeaves } from './queries';
import { certificateColor } from './types';

const { t } = useI18n();
const format = useTimeFormat();
const KEY = 'huvela.time_off.leaves.my';
const leaves = useMyLeaves();
const CERTIFICATE_PAGE = '/huvela/me/time-off/certificate';

defineExpose({ refresh: () => leaves.refresh() });
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader :title="t(`${KEY}.title`)">
      <template #actions>
        <UButton
          :to="CERTIFICATE_PAGE"
          icon="i-lucide-thermometer"
          :label="t(`${KEY}.tell_sick`)"
        />
      </template>
    </ImansSectionHeader>
    <HuvelaRegion :query="leaves">
      <template #default="{ data }">
        <p
          v-if="!data.linked"
          class="text-muted"
        >
          {{ t(`${KEY}.not_linked`) }}
        </p>
        <div
          v-else
          class="flex flex-col gap-6"
        >
          <p
            v-if="data.absences.length === 0 && data.certificates.length === 0"
            class="text-muted"
          >
            {{ t(`${KEY}.nothing`) }}
          </p>
          <ul
            v-if="data.absences.length > 0"
            class="flex flex-col gap-3"
            :aria-label="t(`${KEY}.absences`)"
          >
            <li
              v-for="absence in data.absences"
              :key="absence.absenceId"
              class="flex flex-col gap-3 rounded-md border border-default p-4"
            >
              <div class="flex flex-col gap-1">
                <span class="font-medium text-highlighted">{{ absence.category ? t(`huvela.time_off.leaves.categories.${absence.category}`) : t(`${KEY}.absence`) }}</span>
                <span class="text-sm text-muted">
                  {{ t(`${KEY}.dates`, { from: format.date(absence.startsOn), to: absence.endsOn ? format.date(absence.endsOn) : t(`${KEY}.open_end`) }) }}
                </span>
                <span
                  v-if="absence.state === 'reported'"
                  class="text-sm text-muted"
                >{{ t(`${KEY}.waiting_hr`) }}</span>
              </div>
              <UButton
                v-if="absence.certificateNeeded"
                :to="`${CERTIFICATE_PAGE}?absence=${absence.absenceId}`"
                icon="i-lucide-camera"
                color="neutral"
                variant="outline"
                class="min-h-16 justify-center"
                :label="t(`${KEY}.send_file`)"
              />
            </li>
          </ul>
          <div
            v-if="data.certificates.length > 0"
            class="flex flex-col gap-3"
          >
            <h3 class="text-sm font-medium text-muted">
              {{ t(`${KEY}.certificates`) }}
            </h3>
            <ul class="flex flex-col gap-2">
              <li
                v-for="certificate in data.certificates"
                :key="certificate.id"
                class="flex flex-col gap-1 rounded-md border border-default p-4"
              >
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-highlighted">{{ t(`${KEY}.sent_on`, { date: format.instant(certificate.receivedAt) }) }}</span>
                  <UBadge
                    :label="t(`huvela.time_off.leaves.certificate_states.${certificate.reviewState}`)"
                    :color="certificateColor(certificate.reviewState)"
                    variant="subtle"
                  />
                </div>
                <span
                  v-if="!certificate.hasFile"
                  class="text-sm text-muted"
                >{{ t(`${KEY}.no_file_yet`) }}</span>
                <span
                  v-if="certificate.reviewNote"
                  class="text-sm text-default"
                >{{ certificate.reviewNote }}</span>
              </li>
            </ul>
          </div>
          <div
            v-if="data.protections.length > 0"
            class="flex flex-col gap-2"
          >
            <h3 class="text-sm font-medium text-muted">
              {{ t(`${KEY}.protections`) }}
            </h3>
            <p
              v-for="protection in data.protections"
              :key="protection.id"
              class="text-default"
            >
              {{ t(protection.windowTo ? `${KEY}.protected_until` : `${KEY}.protected_open`, { from: format.date(protection.windowFrom), to: protection.windowTo ? format.date(protection.windowTo) : '' }) }}
            </p>
          </div>
        </div>
      </template>
    </HuvelaRegion>
  </section>
</template>
