import { describe, expect, it } from "vitest";
import { formatUsdc, parseUsdc } from "../src/index";

describe("USDC helpers", () => {
  it("uses 6 token decimals", () => {
    expect(parseUsdc("1.25")).toBe(1_250_000n);
    expect(formatUsdc(80_000_000n)).toBe("80");
  });
});
