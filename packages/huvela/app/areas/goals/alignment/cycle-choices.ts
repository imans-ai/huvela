export function cycleChoices(cycles: readonly { id: string; name: string }[] | undefined, mounted: boolean) {
  return mounted ? (cycles ?? []).map(({ id, name }) => ({ value: id, label: name })) : [];
}
