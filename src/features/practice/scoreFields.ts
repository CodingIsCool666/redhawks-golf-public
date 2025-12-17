export function optionalNumber(fields: FormData, name: string) {
  const value = fields.get(name);
  return typeof value === "string" && value !== "" ? Number(value) : null;
}

export function hasInvalidScoreNumber(form: HTMLFormElement) {
  return Array.from(
    form.querySelectorAll<HTMLInputElement>('input[type="number"]'),
  ).some(({ validity }) => {
    const { badInput, rangeOverflow, rangeUnderflow, stepMismatch } = validity;
    return badInput || rangeOverflow || rangeUnderflow || stepMismatch;
  });
}
