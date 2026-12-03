import { expect } from "@playwright/test";

export async function expectSeriesGradient(locator, property, palette) {
  await expect.poll(() => locator.evaluate((shape, property) => {
    const paint = getComputedStyle(shape).getPropertyValue(property);
    const id = paint.match(/url\(["']?[^#)]*#([^"')]+)["']?\)/)?.[1];
    const gradient = id && document.getElementById(decodeURIComponent(id));
    if (!gradient || gradient.localName !== "linearGradient" || gradient.ownerSVGElement !== shape.ownerSVGElement) {
      return { paint };
    }
    const stops = [...gradient.querySelectorAll("stop")].map(stop => getComputedStyle(stop).stopColor);
    const probe = document.createElementNS("http://www.w3.org/2000/svg", "stop");
    shape.parentNode.append(probe);
    const expected = ["from", "to"].map(end => {
      probe.style.stopColor = `var(--ccc-series-${end})`;
      return getComputedStyle(probe).stopColor;
    });
    probe.remove();
    return {
      palette: shape.closest("[data-palette]")?.dataset.palette,
      matches: stops[0] === expected[0] && stops.at(-1) === expected[1],
      distinct: stops[0] !== stops.at(-1),
    };
  }, property)).toEqual({ palette, matches: true, distinct: true });
}
