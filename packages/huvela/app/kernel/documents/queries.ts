/**
 * The documents module's composables: its reads, its commands and opening a version through a
 * read link. Exported by the module's client entry (`./index.ts`); the components of this folder
 * import them from here.
 */
import { type MaybeRefOrGetter, ref, toValue } from 'vue';
import { type HuvelaCommand, type HuvelaQuery, type Failure, describeFailure, useHuvelaCommand, useHuvelaQuery, useScreensFetch } from '../screens';
import type { DocumentDetail, DocumentView, MyDocuments, ReadLink, RequestView } from './forms';

const BASE = '/api/huvela/ui/documents';

/** The viewer's own Documents and the requests waiting for them. */
export function useMyDocuments(): HuvelaQuery<MyDocuments> {
  return useHuvelaQuery<MyDocuments>(`${BASE}/mine`, { isEmpty: mine => mine.linked && mine.documents.length === 0 && mine.requests.length === 0 });
}

/** One Document with its versions. */
export function useDocument(id: MaybeRefOrGetter<string>): HuvelaQuery<DocumentDetail> {
  return useHuvelaQuery<DocumentDetail>(() => `${BASE}/${toValue(id)}`, { enabled: () => !!toValue(id) });
}

/** Whom a list of Documents is about: a Person, a relationship, or another record. */
export interface DocumentsSubject {
  readonly personId?: string;
  readonly relationshipId?: string;
  readonly subjectKind?: string;
  readonly subjectId?: string;
}

/** The Documents of a subject the viewer may see, newest first. */
export function useDocumentsOf(subject: MaybeRefOrGetter<DocumentsSubject>): HuvelaQuery<readonly DocumentView[]> {
  return useHuvelaQuery<readonly DocumentView[]>(BASE, {
    query: () => ({ ...toValue(subject) }),
    isEmpty: rows => rows.length === 0,
  });
}

export interface UploadBody {
  readonly type?: string;
  readonly file: { readonly name: string; readonly content: string };
  readonly title?: string;
  readonly reason?: string;
  readonly expiresOn?: string;
}

/** Fulfils a request by uploading its Document (send the request's version). */
export function useFulfilRequest(requestId: MaybeRefOrGetter<string>): HuvelaCommand<UploadBody, RequestView> {
  return useHuvelaCommand<UploadBody, RequestView>('POST', () => `${BASE}/requests/${toValue(requestId)}/fulfil`);
}

/** A person's own upload outside any request: it waits for review as a draft Document. */
export function useSubmitOwnDocument(): HuvelaCommand<UploadBody, DocumentView> {
  return useHuvelaCommand<UploadBody, DocumentView>('POST', `${BASE}/mine`);
}

/** Adds a version to a Document (send the Document's version). */
export function useStoreVersion(documentId: MaybeRefOrGetter<string>): HuvelaCommand<UploadBody, DocumentView> {
  return useHuvelaCommand<UploadBody, DocumentView>('POST', () => `${BASE}/${toValue(documentId)}/versions`);
}

/**
 * Opens a version through a short-lived read link: an image in a new tab when asked, any other file
 * as a download. `failure` holds why the link was refused.
 */
export function useOpenVersion() {
  const fetcher = useScreensFetch();
  const pending = ref<string | null>(null);
  const failure = ref<Failure | null>(null);

  async function open(versionId: string, options: { inline?: boolean } = {}): Promise<void> {
    pending.value = versionId;
    failure.value = null;
    try {
      const link = await fetcher(`${BASE}/versions/${versionId}/link`, { method: 'POST', body: { inline: options.inline ?? false } }) as ReadLink;
      const anchor = document.createElement('a');
      anchor.href = link.url;
      anchor.rel = 'noopener';
      if (link.disposition === 'inline') anchor.target = '_blank';
      anchor.click();
    }
    catch (error) {
      failure.value = describeFailure(error);
    }
    finally {
      pending.value = null;
    }
  }

  return {
    open,
    get pending() {
      return pending.value;
    },
    get failure() {
      return failure.value;
    },
  };
}
