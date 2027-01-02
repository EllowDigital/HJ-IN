// Read small lookup directories in stable order. Each page gets a fresh
// query with the original filters and the caller's database permissions.
export async function readDirectory<T>(
  page: (
    first: number,
    last: number,
  ) => PromiseLike<{ data: T[] | null; error: { code: string } | null }>,
  failure: string,
): Promise<T[]> {
  const rows: T[] = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const { data, error } = await page(offset, offset + size - 1);
    // An exact multiple may end in a 416 instead of an empty array.
    if (offset > 0 && error?.code === "PGRST103") return rows;
    if (error || !data) throw new Error(failure);
    rows.push(...data);
    if (data.length < size) return rows;
  }
}
