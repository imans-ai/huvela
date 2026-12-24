export const endpoint = '/api/huvela/ui/intranet/library';
export const key = 'huvela.intranetLibrary';

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  version: number;
  count: number;
}

export interface Variant { locale: string; title: string; summary: string }
export type LibraryKind = 'document' | 'link' | 'policy_reference';
export interface LibraryRow extends Variant {
  id: string;
  folderId: string;
  version: number;
  kind: LibraryKind;
  state: 'draft' | 'published' | 'archived';
  reviewBy?: string | null;
}

export interface LibraryPage {
  folders: Folder[];
  path: Folder[];
  items: LibraryRow[];
  articles: { key: string; title: string; summary: string; href: string }[];
}

interface Revision {
  id: string;
  number: number;
  variants: Variant[];
  url: string | null;
  documentVersionId: string | null;
  altText: string | null;
  changeNote: string | null;
}

export interface LibraryDetail {
  id: string;
  version: number;
  kind: LibraryKind;
  state: LibraryRow['state'];
  editable: boolean;
  current: Revision | null;
  draft: Revision | null;
  history: Revision[];
  downloads: Record<string, { url: string }>;
  display: { url: string } | null;
  policy: { versionId: string; number: number; acceptance: string | null } | null;
}
