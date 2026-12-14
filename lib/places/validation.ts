export const cleanPlaceName = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const name = value.replace(/\s+/g, " ").trim();
  return name.length >= 1 && name.length <= 40 ? name : null;
};
export interface Place { id: string; name: string }
