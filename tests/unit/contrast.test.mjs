import assert from "node:assert/strict";
import test from "node:test";
import { buildMobileListCss } from "../../lib/payload.mjs";

const list = { enabled: true, veil: 76, blur: 15, backdrop: 12, hideBehind: true };
const css = (settings) => buildMobileListCss({ mobileList: { ...list, ...settings } });

test("mobile contrast does not change the default stylesheet or opaque sheets", () => {
  assert.equal(css({}), css({ highContrast: false }));
  assert.equal(css({ highContrast: true, veil: 100 }), css({ veil: 100 }));
  assert.equal(css({ highContrast: true, enabled: false }), css({ enabled: false }));
  assert.notEqual(css({ highContrast: true }), css({}));
});


test("single-line folder titles use the neutral contrast rule only when enabled", () => {
  const title = '[data-sidebar-row][data-testid="sidebar-row-folder"] span.truncate.font-normal[class~="text-foreground/75"]';
  assert.equal(css({}).includes(title), false);
  assert.equal(css({ highContrast: false }).includes(title), false);
  const rule = css({ highContrast: true }).split("\n").find(line => line.includes(title));
  assert.ok(rule?.startsWith('html.dark [data-mobile="true"][data-sidebar="sidebar"]'));
  for (const state of ['[aria-current="page"]', ':disabled', '[aria-disabled="true"]', '.text-success-foreground', '.text-warning-foreground', '.text-info-foreground', '.text-error-foreground']) {
    assert.ok(rule.includes(state));
  }
});
