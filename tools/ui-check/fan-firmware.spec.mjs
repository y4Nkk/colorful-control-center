import { expect, test } from "@playwright/test";
import { MOCK_IPC } from "./mock-ipc.mjs";
import { openWorkspace } from "./workspace.mjs";

test.beforeEach(async ({ page }) => {
  await page.addInitScript({ content: MOCK_IPC });
  await page.goto("/");
});

const fanWrites = page => page.evaluate(() => window.__uiFixture.calls.filter(({ command }) =>
  /^(save_custom_fan|set_fan|restore_fan)/.test(command)));
const editCurve = page => page.getByRole("button", { name: "编辑曲线", exact: true });
const curveDialog = page => page.getByRole("dialog", { name: "风扇曲线", exact: true });
const applyCurve = page => curveDialog(page).getByRole("button", { name: "应用", exact: true });

test("固件实读端点支持输入和拖动，终点强度沿用固件上限", async ({ page }) => {
  await page.evaluate(() => { window.__uiFixture.fan.fans[0].t4 = 99; });
  await openWorkspace(page, "性能与散热");
  await editCurve(page).click();
  const dialog = curveDialog(page);
  const start = dialog.getByRole("spinbutton", { name: "T1 温度", exact: true });
  const end = dialog.getByRole("spinbutton", { name: "T4 温度", exact: true });
  await expect(end).toHaveValue("99");
  await expect(dialog.getByLabel("T4 固件风扇强度")).toHaveText("100%");
  await start.fill("35");
  await start.press("Enter");
  const endpoint = dialog.getByRole("slider", { name: "T4 可调点，左右调温度", exact: true });
  const plot = await dialog.locator(".ccc-plot").boundingBox();
  const handle = await endpoint.boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(plot.x + plot.width * 0.95, handle.y + handle.height / 2, { steps: 6 });
  await page.mouse.up();
  const requestedEnd = Number(await end.inputValue());
  expect(requestedEnd).toBeGreaterThan(90);
  expect(requestedEnd).toBeLessThan(99);
  expect(await fanWrites(page)).toEqual([]);
  await applyCurve(page).click();
  await expect.poll(() => fanWrites(page)).toMatchObject([{ command: "save_custom_fan_curves", args: {
    changes: { curves: { cpu: { t1: 35, t2: 60, d2Pct: 50, t3: 90, d3Pct: 99, t4: requestedEnd } } },
  } }]);
  await page.getByRole("radio", { name: "自定义", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__uiFixture.fan.fans[0])).toMatchObject({
    t1: 35, t4: requestedEnd, d4Pct: 100,
  });
  await editCurve(page).click();
  const middle = curveDialog(page).getByRole("spinbutton", { name: "T2 温度", exact: true });
  await middle.fill("61");
  await applyCurve(page).click();
  await expect.poll(async () => (await fanWrites(page)).at(-1)).toMatchObject({
    command: "save_custom_fan_curves", args: { changes: { curves: { cpu: { t1: 35, t2: 61, t4: requestedEnd } } } },
  });
});

test("选择自动后保留固件静音回读，偏移提交绑定实际档位", async ({ page }) => {
  await page.evaluate(() => {
    const data = window.__uiFixture;
    data.fan.currentMode = 8;
    if (!data.fan.availableModes.includes(8)) data.fan.availableModes.push(8);
    data.fan.offsetPct = 20;
    data.fanReportsSilentOnAuto = true;
  });
  await openWorkspace(page, "性能与散热");
  const cooling = page.getByRole("region", { name: "散热控制", exact: true });
  const offset = cooling.getByRole("slider", { name: "加速偏移", exact: true });
  await expect(offset).toHaveAccessibleDescription("调高偏移时会核对实际转速。");
  const auto = cooling.getByRole("radio", { name: "自动", exact: true });
  await auto.click();
  await expect(auto).toBeChecked();
  await expect(cooling.getByRole("status", { name: "当前控制" })).toHaveText("固件当前报告静音档");
  await offset.press("ArrowRight");
  await expect.poll(() => fanWrites(page)).toEqual([
    { command: "set_fan_mode", args: { mode: 0 } },
    { command: "set_fan_offset", args: { expected: { mode: 2, slot: null, offsetPct: 20 }, pct: 21, allowModeChange: false } },
  ]);
});

test("寂静档限速时，取消或仅尝试寂静不会提交切档，经确认可在自动档提速", async ({ page }) => {
  await page.evaluate(() => {
    const data = window.__uiFixture;
    data.fan.availableModes.push(8);
    data.fan.currentMode = 8;
    data.fan.offsetPct = 20;
    data.quietOffsetLimited = true;
  });
  await openWorkspace(page, "性能与散热");
  const cooling = page.getByRole("region", { name: "散热控制", exact: true });
  const offset = cooling.getByRole("slider", { name: "加速偏移", exact: true });
  const quiet = cooling.getByRole("radio", { name: "寂静模式", exact: true });
  const dialog = page.getByRole("dialog", { name: "确认寂静档提速", exact: true });
  await offset.press("ArrowRight");
  await expect(dialog).toContainText("21%");
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  expect(await fanWrites(page)).toEqual([]);
  await expect(offset).toHaveValue("20");

  await offset.press("ArrowRight");
  await dialog.getByRole("button", { name: "仅尝试寂静档", exact: true }).click();
  await expect(cooling.getByRole("alert")).toContainText("已恢复写入前状态");
  await expect(quiet).toBeChecked();
  await expect(offset).toHaveValue("20");
  await offset.press("ArrowRight");
  await dialog.getByRole("button", { name: "允许切档提速", exact: true }).click();
  await expect(cooling.getByRole("radio", { name: "自动", exact: true })).toBeChecked();
  await expect(offset).toHaveValue("21");
  await expect(cooling.getByRole("alert")).toHaveCount(0);
  const expected = { mode: 8, slot: null, offsetPct: 20 };
  expect(await fanWrites(page)).toEqual([
    { command: "set_fan_offset", args: { expected, pct: 21, allowModeChange: false } },
    { command: "set_fan_offset", args: { expected, pct: 21, allowModeChange: true } },
  ]);
});
