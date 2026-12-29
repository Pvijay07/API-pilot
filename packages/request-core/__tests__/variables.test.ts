import { describe, expect, it } from "vitest";
import { interpolateTemplate, lookupVariable, resolveDynamicVariable } from "../variables";

describe("variables", () => {
  it("resolves dynamic variables", () => {
    expect(resolveDynamicVariable("$guid")).toMatch(/^[0-9a-f-]{36}$/i);
    expect(Number(resolveDynamicVariable("$timestamp"))).toBeGreaterThan(1_700_000_000);
    expect(resolveDynamicVariable("$randomEmail")).toContain("@example.com");
    expect(resolveDynamicVariable("$unknown")).toBeUndefined();
  });

  it("enforces scope precedence local > environment > collection > global", () => {
    const scopes = {
      global: { a: "g", b: "g", c: "g", d: "g" },
      collection: { b: "c", c: "c", d: "c" },
      environment: { c: "e", d: "e" },
      local: { d: "l" },
    };
    expect(lookupVariable("a", scopes)?.value).toBe("g");
    expect(lookupVariable("b", scopes)?.value).toBe("c");
    expect(lookupVariable("c", scopes)?.value).toBe("e");
    expect(lookupVariable("d", scopes)?.value).toBe("l");
  });

  it("interpolates templates while preserving unknown keys", () => {
    const out = interpolateTemplate("{{baseUrl}}/users/{{missing}}/{{$randomInt}}", {
      environment: { baseUrl: "https://api.example.com" },
    });
    expect(out).toMatch(/^https:\/\/api\.example\.com\/users\/\{\{missing\}\}\/\d+$/);
  });
});
