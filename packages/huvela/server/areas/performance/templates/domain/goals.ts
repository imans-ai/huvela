export interface GoalSnapshot {
  readonly goals: readonly {
    readonly ref: string;
    readonly title: string;
    readonly attainment: number | null;
    readonly weight: number | null;
    readonly final: boolean;
  }[];
  readonly context: readonly { readonly ref: string; readonly title: string }[];
}
