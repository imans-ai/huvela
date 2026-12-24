<script setup lang="ts">
/**
 * Choosing the images and PDF files of an announcement, a post or a comment: "Add images or files"
 * opens the file chooser; each image is re-encoded in the browser (which drops where a photo was
 * taken) and shown with a field for what it shows; each item moves up or down with buttons and is
 * removed with one. The notice about colleagues' images sits under the list. One column on every
 * width; the buttons keep their default size.
 */
import { computed, ref } from 'vue';
import { ACCEPTED_ATTACHMENTS, ATTACHMENT_LIMITS, type PickedAttachment, moved } from './attachments';
import { prepareAttachment } from './prepare';

const props = withDefaults(defineProps<{
  /** How many the save takes. */
  max?: number;
  /** Alternative text is asked on every image (an official announcement); otherwise offered. */
  altTextRequired?: boolean;
  /** The notice about images of colleagues (social Spaces). */
  imagesNotice?: boolean;
}>(), { max: ATTACHMENT_LIMITS.perPublication, altTextRequired: false, imagesNotice: false });
const model = defineModel<PickedAttachment[]>({ required: true });

const { t } = useI18n();
const input = ref<HTMLInputElement | null>(null);
const preparing = ref(false);
const problem = ref<string | null>(null);
const full = computed(() => model.value.length >= props.max);

async function chosen(event: Event) {
  const files = [...((event.target as HTMLInputElement).files ?? [])];
  (event.target as HTMLInputElement).value = '';
  problem.value = null;
  preparing.value = true;
  const next = [...model.value];
  for (const file of files) {
    if (next.length >= props.max) {
      problem.value = t('huvela.intranet.publications.attachments.too_many', { max: props.max });
      break;
    }
    const prepared = await prepareAttachment(file);
    if ('refused' in prepared) {
      problem.value = t(`huvela.intranet.publications.attachments.refused.${prepared.refused}`, { file: file.name });
      continue;
    }
    next.push(prepared);
  }
  model.value = next;
  preparing.value = false;
}

function move(index: number, step: -1 | 1) {
  model.value = moved(model.value, index, step);
}

function remove(index: number) {
  model.value = model.value.filter((_, position) => position !== index);
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <ul
      v-if="model.length > 0"
      class="flex flex-col gap-3"
    >
      <li
        v-for="(item, index) in model"
        :key="item.key"
        class="flex flex-col gap-3 rounded-md border border-default p-3 @3xl:flex-row @3xl:items-start"
      >
        <img
          v-if="item.kind === 'image' && item.preview"
          :src="item.preview"
          :alt="item.altText"
          class="aspect-video w-full rounded-md bg-elevated object-cover @3xl:w-40"
        >
        <span
          v-else
          class="flex items-center gap-2 text-sm"
        >
          <UIcon
            :name="item.kind === 'image' ? 'i-lucide-image' : 'i-lucide-file-text'"
            class="size-5 text-muted"
          />
          {{ item.fileName }}
        </span>
        <div class="flex flex-1 flex-col gap-2">
          <UFormField
            v-if="item.kind === 'image'"
            :name="`attachments.${index}.altText`"
            :label="t('huvela.intranet.publications.attachments.alt_text')"
            :description="t(altTextRequired ? 'huvela.intranet.publications.attachments.alt_text_required' : 'huvela.intranet.publications.attachments.alt_text_help')"
            :required="altTextRequired"
          >
            <UInput
              v-model="item.altText"
              class="w-full"
              :maxlength="ATTACHMENT_LIMITS.altTextMax"
            />
          </UFormField>
          <div class="flex flex-wrap gap-2">
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-arrow-up"
              :label="t('huvela.intranet.publications.attachments.move_up')"
              :disabled="index === 0"
              @click="move(index, -1)"
            />
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-arrow-down"
              :label="t('huvela.intranet.publications.attachments.move_down')"
              :disabled="index === model.length - 1"
              @click="move(index, 1)"
            />
            <UButton
              color="neutral"
              variant="ghost"
              icon="i-lucide-trash-2"
              :label="t('huvela.intranet.publications.attachments.remove')"
              @click="remove(index)"
            />
          </div>
        </div>
      </li>
    </ul>
    <input
      ref="input"
      type="file"
      class="hidden"
      multiple
      :accept="ACCEPTED_ATTACHMENTS"
      @change="chosen"
    >
    <UButton
      class="self-start"
      color="neutral"
      variant="outline"
      icon="i-lucide-paperclip"
      :label="t('huvela.intranet.publications.attachments.add')"
      :loading="preparing"
      :disabled="full"
      @click="input?.click()"
    />
    <p class="text-sm text-muted">
      {{ t('huvela.intranet.publications.attachments.kinds_help', { max }) }}
    </p>
    <p
      v-if="imagesNotice"
      class="text-sm text-muted"
    >
      {{ t('huvela.intranet.publications.attachments.colleagues_notice') }}
    </p>
    <ImansFormError
      v-if="problem"
      :message="problem"
    />
  </div>
</template>
