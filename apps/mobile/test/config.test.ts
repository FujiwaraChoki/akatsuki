// AKATSUKI_UI builds the redesigned apps from this project; without it the app's config must stay what it is.
import tokens from "@akatsuki/tokens/tokens.json";
import type { ConfigContext, ExpoConfig } from "expo/config";
import { afterEach, describe, expect, it, vi } from "vitest";
import appConfig, { NATIVE_THEME } from "../app.config";

const configFor = (ui?: string): ExpoConfig => {
  vi.stubEnv("AKATSUKI_UI", ui);
  return appConfig({ config: {} } as ConfigContext);
};

afterEach(() => vi.unstubAllEnvs());

describe("app config", () => {
  it("describes today's app when no UI is chosen", () => {
    const c = configFor(undefined);
    expect(c.name).toBe("Akatsuki");
    expect(c.scheme).toBe("akatsuki");
    expect(c.ios?.bundleIdentifier).toBe("vc.akatsuki.app");
    expect(c.android?.package).toBe("vc.akatsuki.app");
    expect(c.android?.intentFilters?.map((f) => f.data)).toEqual([[{ scheme: "akatsuki" }]]);
    expect(c.plugins).toContain("expo-router");
    expect(configFor("")).toEqual(c);
  });

  it.each([
    ["focus", "Akatsuki Focus"],
    ["page", "Akatsuki Page"],
  ])("changes only the routes, name, ids and scheme for %s", (ui, name) => {
    const today = configFor(undefined);
    const c = configFor(ui);
    const scheme = `akatsuki-${ui}`;
    expect(c).toEqual({
      ...today,
      name,
      scheme,
      ios: { ...today.ios, bundleIdentifier: `vc.akatsuki.app.${ui}` },
      android: {
        ...today.android,
        package: `vc.akatsuki.app.${ui}`,
        intentFilters: today.android?.intentFilters?.map((f) => ({ ...f, data: [{ scheme }] })),
      },
      plugins: today.plugins?.map((p) => (p === "expo-router" ? ["expo-router", { root: `app-${ui}` }] : p)),
    });
    expect(c.plugins).not.toContain("expo-router");
  });

  it("draws native chrome in the token colours", () => {
    expect(NATIVE_THEME.LIGHT_BACKGROUND).toBe(tokens.color.light.background);
    expect(NATIVE_THEME.DARK_BACKGROUND).toBe(tokens.color.dark.background);
    expect(NATIVE_THEME.ACCENT).toBe(tokens.color.light.accent);
  });

  it("refuses a UI it does not know", () => {
    expect(() => configFor("pages")).toThrow(/focus or page/);
  });
});
