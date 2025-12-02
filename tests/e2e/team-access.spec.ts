import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { z } from "zod";

const codes = z.object({
  oobCodes: z
    .array(
      z.object({
        email: z.string(),
        oobCode: z.string(),
        requestType: z.string(),
      }),
    )
    .optional(),
});
const authUrl = "http://127.0.0.1:9099";

async function verifyDemoEmail(email: string) {
  let code = "";
  await expect
    .poll(async () => {
      const response = await fetch(
        authUrl + "/emulator/v1/projects/demo-redhawks-golf/oobCodes",
      );
      expect(response.ok).toBe(true);
      const emails = codes.parse(await response.json()).oobCodes ?? [];
      code =
        emails.find(
          (item) => item.email === email && item.requestType === "VERIFY_EMAIL",
        )?.oobCode ?? "";
      return Boolean(code);
    })
    .toBe(true);
  const response = await fetch(
    authUrl +
      "/identitytoolkit.googleapis.com/v1/accounts:update?key=emulator-only",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ oobCode: code }),
    },
  );
  expect(response.ok).toBe(true);
}

async function fillCredentials(page: Page, email: string, password: string) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
}

test("verified applicant needs coach approval and loses access when revoked", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const password = process.env.REDHAWKS_E2E_PASSWORD;
  if (!password)
    throw new Error("The emulator fixture password was not initialized.");
  const email = "applicant-" + randomUUID() + "@example.test";
  const name = "Sample applicant " + testInfo.project.name;

  await page.goto("/coach/members");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByRole("link", { name: "Create an account" }).click();
  await fillCredentials(page, email, password);
  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(
    page.getByRole("heading", { name: "Verify your email" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Send verification email" }).click();
  await expect(
    page.getByText("Verification email sent.", { exact: false }),
  ).toBeVisible();
  await verifyDemoEmail(email);
  await page.getByRole("button", { name: "I’ve verified my email" }).click();
  await expect(
    page.getByRole("heading", { name: "Request team access" }),
  ).toBeVisible();
  await page.getByLabel("Name your coach recognizes").fill(name);
  await page.getByRole("button", { name: "Request access" }).click();
  await expect(
    page.getByRole("heading", { name: "Request pending" }),
  ).toBeVisible();
  await page.goto("/player/home");
  await expect(
    page.getByRole("heading", { name: "Request pending" }),
  ).toBeVisible();

  const coachContext = await browser.newContext({ baseURL });
  try {
    const coach = await coachContext.newPage();
    await coach.goto("/coach/members");
    await fillCredentials(coach, "coach@example.test", password);
    await coach.getByRole("button", { name: "Sign in" }).click();
    await expect(
      coach.getByRole("heading", { name: "Team access" }),
    ).toBeVisible();
    await coach.getByRole("button", { name: "Approve " + name }).click();
    await expect(page.getByRole("heading", { name: "My team" })).toBeVisible();
    await expect(
      page.getByText("Your coach approved your team access."),
    ).toBeVisible({ timeout: 12_000 });

    await page.goto("/coach/members");
    await expect(
      page.getByRole("heading", { name: "Coach access required" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Return to team home" }).click();
    await coach
      .getByRole("button", { name: "Revoke access for " + name })
      .click();
    await coach.getByRole("button", { name: "Confirm revocation" }).click();
    await expect(
      page.getByRole("heading", { name: "Access revoked" }),
    ).toBeVisible();
    await expect(
      page.getByText("Your coach approved your team access."),
    ).toHaveCount(0);

    await coach.getByRole("button", { name: "Sign out" }).click();
    await expect(coach.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(coach.getByRole("heading", { name: "Roster" })).toHaveCount(0);
  } finally {
    await coachContext.close();
  }
});
