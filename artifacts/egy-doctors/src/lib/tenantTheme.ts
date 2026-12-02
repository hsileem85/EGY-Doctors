import type { TenantSettings } from "@/lib/api";

export type ThemePreset = "clean" | "modern" | "premium";
export type HeaderStyle = "light" | "brand" | "dark";

type Rgb = { r: number; g: number; b: number };

function hexToRgb(hex: string): Rgb {
  const value = hex.replace("#", "");
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
  };
}

function rgbToHex({ r, g, b }: Rgb) {
  return `#${[r, g, b].map(v => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
}

function mix(hex: string, target: string, amount: number) {
  const a = hexToRgb(hex);
  const b = hexToRgb(target);
  return rgbToHex({
    r: a.r + (b.r - a.r) * amount,
    g: a.g + (b.g - a.g) * amount,
    b: a.b + (b.b - a.b) * amount,
  });
}

export function hexToHsl(hex: string) {
  let { r, g, b } = hexToRgb(hex);
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return `${Math.round(h * 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
}

function foregroundFor(hex: string) {
  const { r, g, b } = hexToRgb(hex);
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  return luma > 155 ? "#0f172a" : "#ffffff";
}

export interface ResolvedTenantTheme {
  brand: string;
  brandForeground: string;
  preset: ThemePreset;
  headerStyle: HeaderStyle;
  page: string;
  surface: string;
  surfaceMuted: string;
  foreground: string;
  mutedForeground: string;
  border: string;
  hero: string;
  heroForeground: string;
  header: string;
  headerForeground: string;
  footer: string;
  footerForeground: string;
  radius: string;
  shadow: string;
}

export function resolveTenantTheme(settings: Partial<TenantSettings>): ResolvedTenantTheme {
  const brand = settings.brandColor || settings.primaryColor || "#2563eb";
  const preset = settings.themePreset || "clean";
  const headerStyle = settings.headerStyle || "light";
  const brandForeground = foregroundFor(brand);

  const presetValues = {
    clean: {
      page: "#f8fafc", surface: "#ffffff", surfaceMuted: "#f1f5f9",
      hero: "#ffffff", heroForeground: "#0f172a", border: "#e2e8f0",
      radius: "0.75rem", shadow: "0 1px 3px rgba(15, 23, 42, 0.08)",
    },
    modern: {
      page: mix(brand, "#ffffff", 0.94), surface: "#ffffff", surfaceMuted: mix(brand, "#ffffff", 0.90),
      hero: mix(brand, "#ffffff", 0.86), heroForeground: "#0f172a", border: mix(brand, "#ffffff", 0.76),
      radius: "1rem", shadow: "0 8px 24px rgba(15, 23, 42, 0.08)",
    },
    premium: {
      page: "#f5f6f8", surface: "#ffffff", surfaceMuted: "#eef0f4",
      hero: "#111827", heroForeground: "#ffffff", border: "#dfe3e8",
      radius: "0.5rem", shadow: "0 10px 30px rgba(15, 23, 42, 0.10)",
    },
  }[preset];

  const header = headerStyle === "brand" ? brand : headerStyle === "dark" ? "#0f172a" : "#ffffff";
  const headerForeground = headerStyle === "brand" ? brandForeground : headerStyle === "dark" ? "#ffffff" : "#0f172a";

  return {
    brand, brandForeground, preset, headerStyle,
    ...presetValues,
    foreground: "#0f172a",
    mutedForeground: "#64748b",
    header,
    headerForeground,
    footer: preset === "premium" ? "#0b1220" : "#0f172a",
    footerForeground: "#ffffff",
  };
}

export function tenantThemeVariables(theme: ResolvedTenantTheme): Record<string, string> {
  return {
    "--primary": hexToHsl(theme.brand),
    "--primary-foreground": hexToHsl(theme.brandForeground),
    "--accent": hexToHsl(theme.brand),
    "--accent-foreground": hexToHsl(theme.brandForeground),
    "--ring": hexToHsl(theme.brand),
    "--chart-1": hexToHsl(theme.brand),
    "--background": hexToHsl(theme.page),
    "--foreground": hexToHsl(theme.foreground),
    "--card": hexToHsl(theme.surface),
    "--card-foreground": hexToHsl(theme.foreground),
    "--card-border": hexToHsl(theme.border),
    "--border": hexToHsl(theme.border),
    "--input": hexToHsl(theme.border),
    "--secondary": hexToHsl(theme.surfaceMuted),
    "--secondary-foreground": hexToHsl(theme.foreground),
    "--muted": hexToHsl(theme.surfaceMuted),
    "--muted-foreground": hexToHsl(theme.mutedForeground),
    "--tenant-header": hexToHsl(theme.header),
    "--tenant-header-foreground": hexToHsl(theme.headerForeground),
    "--tenant-hero": hexToHsl(theme.hero),
    "--tenant-hero-foreground": hexToHsl(theme.heroForeground),
    "--tenant-footer": hexToHsl(theme.footer),
    "--tenant-footer-foreground": hexToHsl(theme.footerForeground),
    "--radius": theme.radius,
    "--shadow-md": theme.shadow,
    "--shadow-lg": theme.shadow,
  };
}