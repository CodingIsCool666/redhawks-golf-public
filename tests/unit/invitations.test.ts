import { it, expect } from "vitest";
import {
  parseInvitations,
  rosterRows,
} from "../../src/domain/identity/invitations";
it("accepts comma-separated and pasted spreadsheet rows and normalizes emails", () => {
  expect(
    parseInvitations(
      rosterRows(
        " Sample One , FIRST@Example.test \n\nSample Two\tsecond@example.test",
      ),
    ),
  ).toEqual([
    { displayName: "Sample One", email: "first@example.test" },
    { displayName: "Sample Two", email: "second@example.test" },
  ]);
});
it("rejects a malformed or duplicate roster as a whole", () => {
  for (const rows of [
    "",
    "Missing name",
    "Bad,invalid",
    "Sample,foo@example.test\nOther,FOO@example.test",
    Array(61).fill("Name,a@example.test").join("\n"),
  ])
    expect(() => parseInvitations(rosterRows(rows))).toThrow();
});
