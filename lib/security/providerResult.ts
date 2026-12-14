export async function checked<R extends { data: unknown; error: { message: string } | null }>(result: PromiseLike<R>): Promise<R["data"]> {
  const { data, error } = await result;
  if (error) throw new Error("Provider operation failed");
  return data;
}
