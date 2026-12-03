import { expect } from "@playwright/test";

export async function expectSolidPowerPaint(locator, property, palette) {
  await expect.poll(() => locator.evaluate((shape, property) => {
    const style = getComputedStyle(shape);
    const probe = document.createElementNS("http://www.w3.org/2000/svg", "path");
    probe.style.setProperty(property, "var(--ccc-power-graph)");
    shape.parentNode.append(probe);
    const paint = style.getPropertyValue(property);
    const expected = getComputedStyle(probe).getPropertyValue(property);
    probe.remove();
    return {
      palette: shape.closest("[data-palette]")?.dataset.palette,
      solid: CSS.supports("color", paint),
      matches: paint === expected && style.getPropertyValue("--ccc-power-graph").trim() !== "",
      gradient: !!shape.ownerSVGElement.querySelector("linearGradient, radialGradient"),
    };
  }, property)).toEqual({ palette, solid: true, matches: true, gradient: false });
}
