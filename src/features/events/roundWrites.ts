import { GolfRepositoryError } from "../../application/golf/repositories";

export function roundWriteMessage(error: unknown, fallback: string) {
  return error instanceof GolfRepositoryError ? error.message : fallback;
}

export async function saveRoundRows<T>(
  rows: readonly T[],
  save: (row: T) => Promise<void>,
  progress: (processed: number) => void,
) {
  const errors: { row: T; error: unknown }[] = [];
  const concurrency = 4;
  for (let index = 0; index < rows.length; index += concurrency) {
    const chunk = rows.slice(index, index + concurrency);
    const failures = await Promise.all(
      chunk.map(async (row) => {
        try {
          await save(row);
          return null;
        } catch (error) {
          return { row, error };
        }
      }),
    );
    for (const failure of failures) {
      if (failure !== null) errors.push(failure);
    }
    progress(index + chunk.length);
  }
  return errors;
}
