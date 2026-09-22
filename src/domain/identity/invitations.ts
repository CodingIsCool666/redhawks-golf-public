import { z } from "zod";
import { displayNameSchema } from "./schemas";

export type InviteInput = { displayName: string; email: string };
const address = z.email().max(254);
export const inviteLimit = 60;

export function parseInvitations(rows: InviteInput[]) {
  if (!rows.length || rows.length > inviteLimit)
    throw new Error("Enter 1 to 60 players at a time.");
  const seen = new Set<string>();
  return rows.map(({ displayName, email }, index) => {
    const name = displayNameSchema.safeParse(displayName.trim());
    const mail = address.safeParse(email.trim().toLowerCase());
    if (!name.success || !mail.success)
      throw new Error(`Check the name and email on row ${index + 1}.`);
    if (seen.has(mail.data))
      throw new Error(`Row ${index + 1} repeats an email address.`);
    seen.add(mail.data);
    return { displayName: name.data, email: mail.data };
  });
}

export function rosterRows(text: string): InviteInput[] {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => {
      const split = Math.max(line.lastIndexOf(","), line.lastIndexOf("\t"));
      return {
        displayName: split < 0 ? "" : line.slice(0, split),
        email: line.slice(split + 1),
      };
    });
}

// Firestore Rules independently compute the same key from the verified token.
export async function invitationKey(email: string) {
  const input = new TextEncoder().encode(email.trim().toLowerCase());
  const bytes = await crypto.subtle.digest("SHA-256", input);
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
