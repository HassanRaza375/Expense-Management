import { test as plain, expect, type Page } from "@playwright/test";
import { addUser, fakeServer, newDevice } from "./accountMocks";
import { seedScript } from "./seed";
import { EMAIL, PASSWORD, closeAll } from "./syncHelpers";

// The very first start of the app on a device, with accounts ON (the shell is rewritten by accountMocks; the account server is the fake one, nothing real is reached).
// A new device first offers Sign in / Create account; after signing in it asks for this device's password (the App Lock, separate from the account password).
// No internet, or the account service down: the device-password start as it always was, with one line saying why. (Accounts OFF: e2e/startup.spec.ts.)
const NEW_DEVICE = seedScript({ data: false, unlocked: false }); // no data, no lock, not unlocked in this session
const DEVICE_PASSWORD = "1234";

async function setDevicePassword(page: Page) {
  await page.getByLabel(/^(Device password|Password)$/).fill(DEVICE_PASSWORD);
  await page.getByLabel("Confirm password").fill(DEVICE_PASSWORD);
  await page.getByTestId("lock-submit").click();
  await expect(page.locator("header .font-display")).toHaveText("Dashboard");
}
const stored = (page: Page) =>
  page.evaluate(() => ({ lock: !!localStorage.getItem("hisaab:applock"), hint: JSON.parse(localStorage.getItem("hisaab:auth:hint") ?? "null") as { email: string } | null }));

plain.describe("the first start with accounts on", () => {
  plain("create an account, then set this device's password; the app opens in the account", async ({ browser }) => {
    const server = fakeServer();
    const D = await newDevice(browser, server, { initScript: NEW_DEVICE });
    await D.page.goto("/dashboard");
    await expect(D.page.getByTestId("welcome")).toBeVisible();
    await D.page.getByTestId("welcome-mode-sign-up").click();
    await D.page.getByLabel("Name").fill("New Person");
    await D.page.getByLabel("Email").fill("new@example.test");
    await D.page.getByLabel("Choose a password").fill(PASSWORD);
    await D.page.getByTestId("welcome-submit").click();
    // the account's (empty) data is put on the device and the page reloads into the account: then the device password
    await expect(D.page.getByTestId("lock-lock")).toContainText("You're signed in");
    await expect(D.page.getByTestId("lock-lock")).toContainText("new@example.test");
    expect((await stored(D.page)).lock).toBe(false);
    await setDevicePassword(D.page);
    const s = await stored(D.page);
    expect(s.lock).toBe(true);
    expect(s.hint?.email).toBe("new@example.test");
    expect(server.users.has("new@example.test")).toBe(true);
    // the device password stays on the device: it never went to the server
    expect(server.requests.some((r) => r.body.includes(DEVICE_PASSWORD))).toBe(false);
    // the next start asks for the device password only (no welcome, no server needed)
    await D.page.evaluate(() => sessionStorage.removeItem("hisaab:session-unlocked"));
    await D.page.reload();
    await expect(D.page.getByTestId("lock-unlock")).toContainText("Enter your password to continue");
    expect(D.problems).toEqual([]);
    await closeAll(D);
  });

  plain("sign in with an existing account, a wrong password is explained", async ({ browser }) => {
    const server = fakeServer();
    addUser(server, EMAIL);
    const D = await newDevice(browser, server, { initScript: NEW_DEVICE, allow: [/Failed to load resource/] });
    await D.page.goto("/dashboard");
    await D.page.getByLabel("Email").fill(EMAIL);
    await D.page.getByLabel("Password").fill("not-the-password");
    await D.page.getByTestId("welcome-submit").click();
    await expect(D.page.getByTestId("welcome-message")).toBeVisible();
    await D.page.getByLabel("Password").fill(PASSWORD);
    await D.page.getByTestId("welcome-submit").click();
    await expect(D.page.getByTestId("lock-lock")).toContainText(EMAIL);
    await setDevicePassword(D.page);
    expect((await stored(D.page)).hint?.email).toBe(EMAIL);
    expect(D.problems).toEqual([]);
    await closeAll(D);
  });

  plain("use without an account: the device password, and a way back to signing in", async ({ browser }) => {
    const server = fakeServer();
    const D = await newDevice(browser, server, { initScript: NEW_DEVICE });
    await D.page.goto("/dashboard");
    await D.page.getByTestId("welcome-guest").click();
    await expect(D.page.getByTestId("device-reason")).toContainText("Everything stays on this device");
    await D.page.getByTestId("back-to-sign-in").click();
    await expect(D.page.getByTestId("welcome")).toBeVisible();
    await D.page.getByTestId("welcome-guest").click();
    await setDevicePassword(D.page);
    const s = await stored(D.page);
    expect(s).toEqual({ lock: true, hint: null }); // guest mode
    expect(server.requests.filter((r) => r.path.startsWith("/api/auth/"))).toEqual([]);
    expect(D.problems).toEqual([]);
    await closeAll(D);
  });

  plain("the account service is down: the device-password start with a note, and Try again reaches the welcome once it is back", async ({ browser }) => {
    const server = fakeServer({ down: 503 });
    const D = await newDevice(browser, server, { initScript: NEW_DEVICE, allow: [/Failed to load resource/] });
    await D.page.goto("/dashboard");
    await expect(D.page.getByTestId("device-reason")).toContainText("cannot be reached");
    await expect(D.page.getByText("Set a password to protect Hisaab")).toBeVisible();
    server.down = null;
    await D.page.getByTestId("try-again").click();
    await expect(D.page.getByTestId("welcome")).toBeVisible();
    expect(D.problems).toEqual([]);
    await closeAll(D);
  });

  plain("no internet: the device-password start as before, and the app opens in guest mode", async ({ browser }) => {
    const server = fakeServer();
    const D = await newDevice(browser, server, { initScript: NEW_DEVICE, allow: [/Failed to load resource|net::ERR/] });
    D.net.offline = true;
    await D.page.goto("/dashboard");
    await expect(D.page.getByTestId("device-reason")).toContainText("You are offline");
    await setDevicePassword(D.page);
    expect(await stored(D.page)).toEqual({ lock: true, hint: null });
    expect(D.problems).toEqual([]);
    await closeAll(D);
  });
});
