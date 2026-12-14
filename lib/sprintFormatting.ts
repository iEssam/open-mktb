export type SprintNameTranslator = (number: string) => string;

export function sprintName(number: number, translate: SprintNameTranslator): string {
  return translate(String(number).padStart(2, "0"));
}

export function sprintLabel(sprint: { number: number; name?: string | null }, translate: SprintNameTranslator): string {
  const number = sprintName(sprint.number, translate);
  const name = sprint.name?.trim();
  return name ? `${number} · \u2068${name}\u2069` : number;
}
