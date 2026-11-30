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
});
