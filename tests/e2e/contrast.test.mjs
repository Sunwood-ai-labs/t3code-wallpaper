import assert from "node:assert/strict";
import test from "node:test";
import { buildMobileListCss } from "../../lib/payload.mjs";
import { browserOrSkip } from "./support.mjs";

test("contrast is scoped to neutral mobile labels and controls in dark mode", async (t) => {
  const b = await browserOrSkip(t, { name: "contrast" });
  if (!b) return;
  try {
    const css = buildMobileListCss({ mobileList: { enabled: true, highContrast: true, veil: 76, blur: 15, backdrop: 12 } });
    const result = await b.evaluate(`(() => {
      const title = '<span class="truncate font-normal text-secondary-label">Thread</span>';
      const icon = '<svg class="lucide-settings"></svg>';
      const sheet = document.createElement('section');
      sheet.dataset.sidebar = 'sidebar';
      sheet.dataset.mobile = 'true';
      sheet.innerHTML = '<div data-thread-item>' + title + '</div><button>' + icon + '</button>' +
        '<div data-sidebar-row aria-current="page">' + title + '</div>' +
        '<button disabled>' + icon + '</button><button aria-disabled="true">' + icon + '</button>' +
        ['success', 'warning', 'info', 'error'].map(tone =>
          '<div data-sidebar-row class="text-' + tone + '-foreground">' + title + '</div>').join('');
      document.body.append(sheet);
      const colors = () => [...sheet.querySelectorAll('span,svg')].map(el => getComputedStyle(el).color);
      const before = colors();
      const style = document.createElement('style');
      style.textContent = ${JSON.stringify(css)};
      document.head.append(style);
      const light = colors();
      document.documentElement.classList.add('dark');
      const dark = colors();
      sheet.dataset.mobile = 'false';
      return { before, light, dark, desktop: colors() };
    })()`);
    assert.deepEqual(result.light, result.before);
    assert.deepEqual(result.desktop, result.before);
    assert.equal(result.dark.length, 9);
    assert.notEqual(result.dark[0], result.before[0]);
    assert.notEqual(result.dark[1], result.before[1]);
    assert.deepEqual(result.dark.slice(2), result.before.slice(2));
  } finally {
    await b.close();
  }
});
