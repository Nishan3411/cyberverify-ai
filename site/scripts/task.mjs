import { expect } from "@playwright/test";

export const pages = ["/", "/evaluation/", "/docs/"];

/** Ask in the hero, follow a citation, ask for something unknown, move the threshold, open a mistake, read the evaluation. */
export async function task(page) {
  await page.getByRole("textbox", { name: "A security claim" }).first().fill("kubernetes encrypts secrets");
  await page.keyboard.press("Enter");
  const check = page.locator("#check"), box = check.getByRole("combobox"), said = check.getByRole("status");
  await expect(box).toHaveValue("Kubernetes encrypts secrets by default.");
  await expect(said).toContainText("not among the recorded claims");
  await expect(check.getByRole("heading", { name: "Refuted" })).toBeVisible();
  await check.locator(".cites button").nth(1).click();
  await expect(check.locator("#leaf-1")).toHaveAttribute("data-on", "");

  await box.fill("cookies");
  await expect(check.getByRole("option").first()).toHaveText("Cookies marked Secure are only sent over HTTPS.");
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowUp"); await page.keyboard.press("Escape");
  await box.fill("Our coffee machine is on fire");
  await page.keyboard.press("Escape");
  await check.getByRole("button", { name: "Check it" }).click();
  await expect(said).toContainText("There is no recorded result close to");

  const caution = page.locator("#caution"), slider = caution.getByRole("slider"), wrong = caution.locator("dd").nth(1);
  await expect(caution.locator("dd")).toHaveText(["124", "10", "47", "7"]);
  await slider.focus(); await page.keyboard.press("Home");
  expect(Number(await wrong.textContent())).toBeGreaterThan(20);
  await page.keyboard.press("End");
  await expect(wrong).toHaveText("0");
  await caution.getByRole("button", { name: "Back to the setting in use" }).click();
  await expect(wrong).toHaveText("10");

  await page.locator("#errata").getByRole("button", { name: "TLS 1.2 is no longer secure." }).click();
  await expect(check.getByText("This verdict is probably wrong")).toBeVisible();

  await page.locator("#errata").getByRole("link", { name: "All results and charts" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("How often it is right");
  await page.getByRole("button", { name: /^Everyday wording/ }).click();
  await expect(page.locator(".tile strong").first()).toHaveText("80.0%");
}
