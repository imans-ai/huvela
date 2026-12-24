/** The response shapes of the `handoff` group's routes, as the client reads them. */
export interface HandoffView {
  readonly id: string;
  readonly legalEntityId: string;
  readonly periodId: string;
  readonly competence: string;
  readonly revision: number;
  readonly sheetIds: readonly string[];
  readonly finalSheets: number;
  readonly issuedAt: string;
  readonly accepted: { readonly at: string; readonly by: string } | null;
}
