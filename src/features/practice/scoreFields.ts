import type { ShortGameCard } from "../../domain/golf/round";
import type { HoleKey } from "../../domain/golf/values";

export function optionalNumber(fields: FormData, name: string) {
  const value = fields.get(name);
  return typeof value === "string" && value !== "" ? Number(value) : null;
}

export function readShortGame(
  fields: FormData,
  card: ShortGameCard | undefined,
  key: HoleKey,
): ShortGameCard | undefined {
  const recovery = fields.get("upAndDown");
  const observation = {
    upAndDown:
      recovery === "made" ? true : recovery === "missed" ? false : null,
    proximityFeet: optionalNumber(fields, "proximityFeet"),
    strokesInside160: optionalNumber(fields, "strokesInside160"),
  };
  if (Object.values(observation).some((value) => value !== null))
    return { ...card, [key]: observation };
  if (!card?.[key]) return card;
  const remaining = { ...card };
  delete remaining[key];
  return Object.keys(remaining).length > 0 ? remaining : undefined;
}

export function hasInvalidScoreNumber(form: HTMLFormElement) {
  return Array.from(
    form.querySelectorAll<HTMLInputElement>('input[type="number"]'),
  ).some(({ validity }) => {
    const { badInput, rangeOverflow, rangeUnderflow, stepMismatch } = validity;
    return badInput || rangeOverflow || rangeUnderflow || stepMismatch;
  });
}
