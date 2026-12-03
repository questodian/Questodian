import { describe, expect, it } from "vitest";
import { markdown } from "./markdown";

describe("markdown", () => {
  it("keeps a link's address whole, dice-like parts and all", () => {
    const html = markdown("See [the table](https://example.com/tables/1d6-loot) and roll 1d6.");
    expect(html).toContain('href="https://example.com/tables/1d6-loot"');
    expect(html).toContain(">the table</a>");
  });

  it("keeps code and emphasis inside a link's label", () => {
    expect(markdown("[`npm`](https://npmjs.com)")).toContain("><code>npm</code></a>");
    expect(markdown("[**bold**](https://example.org)")).toContain("><strong>bold</strong></a>");
    expect(markdown("[[Goblin|`the goblin`]]")).toContain("><code>the goblin</code></button>");
  });

  it("still formats ordinary lines", () => {
    const html = markdown("**bold** and *italic* and ~~gone~~");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<em>italic</em>");
    expect(html).toContain("<del>gone</del>");
  });

  it("gets through a very long line of unmatched markers quickly", () => {
    const line = "*_".repeat(50_000);
    const started = performance.now();
    markdown(line);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("only links web addresses", () => {
    expect(markdown("[x](javascript:alert(1))")).not.toContain("<a ");
  });

  it("rolls damage dice at 0 or more, and other dice as written", () => {
    const rolls = (text: string) => [...markdown(text).matchAll(/data-roll="([^"]+)"/g)].map((m) => m[1]);
    // 2024 and 2014 stat blocks, and spell text.
    expect(rolls("*Hit:* 1 (1d4 − 3) Piercing damage.")).toEqual(["max(0, 1d4-3)"]);
    expect(rolls("Hit: 7 (2d6 + 6) slashing damage plus 9 (2d8) Fire damage.")).toEqual(["max(0, 2d6+6)", "max(0, 2d8)"]);
    expect(rolls("each creature takes 8d6 Fire damage")).toEqual(["max(0, 8d6)"]);
    expect(rolls("takes 3d6 damage")).toEqual(["max(0, 3d6)"]);
    // Not damage: Hit Points, counts.
    expect(rolls("**HP** 7 (2d6)")).toEqual(["2d6"]);
    expect(rolls("regains 1d4 for each charge")).toEqual(["1d4"]);
    expect(rolls("roll 1d20 expended charges")).toEqual(["1d20"]);
  });

  it("knows damage however the SRD writes it", () => {
    const rolls = (text: string) => [...markdown(text).matchAll(/data-roll="([^"]+)"/g)].map((m) => m[1]);
    expect(rolls("4 (1d4 – 1) Piercing damage")).toEqual(["max(0, 1d4-1)"]); // an en dash
    expect(rolls("*Hit:* **2d6** damage")).toEqual(["max(0, 2d6)"]);
    expect(rolls("1d8 Necrotic or Radiant damage")).toEqual(["max(0, 1d8)"]);
    expect(rolls("5d8 Acid, Cold, Fire, Lightning, or Thunder damage")).toEqual(["max(0, 5d8)"]);
    expect(rolls("takes an extra 1d6 fire damage")).toEqual(["max(0, 1d6)"]);
    expect(rolls("deals 1d4 extra damage")).toEqual(["max(0, 1d4)"]);
    expect(rolls("takes 2d8 points of fire damage")).toEqual(["max(0, 2d8)"]);
  });
});
