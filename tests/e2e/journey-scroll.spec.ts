import { test, expect } from "./support/mobileTest";

// WebKit cannot inject wheel scrolling in mobile mode. Keep the phone viewport
// with desktop input mode; Chromium still exercises native touch scrolling.
test.use({ viewport: { width: 390, height: 844 }, isMobile: false, hasTouch: true });

for (const design of ["classic", "viola"] as const) {
  for (const theme of ["dark", "light"] as const) {
    for (const choice of [0, 1]) {
      test(`can scroll to and save journey suggestion ${choice + 1} in ${design} ${theme} mode`, {
        tag: ["@mobile-core", "@mobile-smoke"],
      }, async ({ page, context, browserName }) => {
        const now = Date.now();
        const errors: string[] = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.addInitScript(({ theme, design }) => {
          if (localStorage.getItem("nasta_routes")) return;
          localStorage.setItem("nasta_settings", JSON.stringify({ language: "sv", theme, design }));
          localStorage.setItem("nasta_routes", JSON.stringify([
            { id: "journey-scroll", name: "Resor", segments: [] },
          ]));
        }, { theme, design });

        await page.route("https://nominatim.openstreetmap.org/**", route => route.fulfill({ json: [] }));
        await page.route("https://journeyplanner.integration.sl.se/**", route => {
          const url = new URL(route.request().url());
          if (url.pathname.endsWith("/stop-finder")) {
            const name = url.searchParams.get("name_sf");
            return route.fulfill({ json: { locations: [{
              id: name === "Gärdet" ? "1" : "2", name, disassembledName: name, type: "stop",
            }] } });
          }

          const leg = (from: string, to: string, line: string, departure: number, arrival: number) => ({
            origin: { name: from, departureTimePlanned: new Date(now + departure * 60000).toISOString() },
            destination: { name: to, arrivalTimePlanned: new Date(now + arrival * 60000).toISOString() },
            transportation: { name: `Tunnelbana ${line}`, disassembledName: line, product: { name: "METRO" } },
            duration: (arrival - departure) * 60,
            direction: 1,
            directionName: to,
          });
          return route.fulfill({ json: { journeys: [0, 5].map(offset => ({ legs: [
            leg("Gärdet", "T-Centralen", "13", 5 + offset, 15 + offset),
            leg("T-Centralen", "Stadshagen", "10", 18 + offset, 28 + offset),
          ] })) } });
        });
        await page.route("https://transport.integration.sl.se/**", route => route.fulfill({ json: { departures: [] } }));
        await page.route("https://izrgqxgsuhogrukisfrd.supabase.co/**", route => route.fulfill({ json: [] }));

        await page.goto("/Nasta/", { waitUntil: "domcontentloaded" });
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await page.getByRole("button", { name: "Lägg till", exact: true }).click();
        const dialog = page.getByRole("dialog", { name: "+ Lägg till", exact: true });
        await dialog.getByRole("tab", { name: "Resa", exact: true }).click();
        await dialog.getByLabel(/^från$/i).fill("Gärdet");
        await dialog.getByLabel("Till", { exact: true }).fill("Hornsbergs strand");
        await dialog.getByRole("button", { name: "Hitta resa", exact: true }).click();

        const suggestions = dialog.locator(".result-card");
        await expect(suggestions).toHaveCount(2);
        await suggestions.nth(choice).click();
        const details = dialog.locator(".journey-preview .expanded-panel");
        await expect(details).toBeVisible();
        await expect.poll(() => details.evaluate(element => element.style.height)).toBe("");
        const save = dialog.getByRole("button", { name: "Lägg till resa", exact: true });
        await expect(save).not.toBeInViewport();

        // Do not use scrollIntoView or click until real browser input has made the
        // whole action reachable: both can scroll overflow:hidden programmatically.
        if (browserName === "chromium") {
          const cdp = await context.newCDPSession(page);
          for (let swipe = 0; swipe < 4; swipe++) {
            await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 195, y: 710 }] });
            for (let y = 680; y >= 230; y -= 30) {
              await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 195, y }] });
              // These intervals model finger movement, rather than waiting for UI.
              await new Promise(resolve => setTimeout(resolve, 16));
            }
            await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
          }
          await cdp.detach();
        } else {
          await page.mouse.move(195, 650);
          await page.mouse.wheel(0, 2400);
        }
        await expect(save).toBeInViewport({ ratio: 1 });

        // A real click also catches WebKit redirecting focus to the close button
        // and jumping to the top between mousedown and mouseup.
        await save.click();
        await expect(dialog).toBeHidden();
        await expect(dialog).toHaveCount(0);
        const saved = page.locator(".journey-row");
        await expect(saved).toHaveCount(1);
        await expect(saved).toBeInViewport({ ratio: 1 });
        await expect.poll(() => saved.evaluate(element => {
          let opacity = 1;
          for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
            opacity *= Number(getComputedStyle(ancestor).opacity);
          }
          return opacity;
        })).toBeGreaterThan(0.99);
        await expect(saved).toContainText("Gärdet");
        await expect(saved).toContainText("Hornsbergs strand");
        const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem("nasta_routes")!)[0].segments);
        expect(persisted).toHaveLength(1);
        expect(persisted[0].journeyMeta.departureTime).toBe(now + (choice === 0 ? 5 : 10) * 60000);
        await saved.click();
        await page.getByText("Hela resan", { exact: true }).click();
        await expect(page.getByTestId("journeys-page").getByTestId("journey-route-overview")).toBeVisible();
        await page.reload();
        await page.getByRole("navigation").getByRole("button", { name: "Resor", exact: true }).click();
        await expect(saved).toBeInViewport({ ratio: 1 });
        expect(errors).toEqual([]);
      });
    }
  }
}
