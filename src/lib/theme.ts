export type AppTheme = "sunset" | "obsidian";
export type DeviceThemeProfile = "desktop" | "mobile";

export const DESKTOP_THEME_KEY = "app_theme_desktop_v1";
export const MOBILE_THEME_KEY = "app_theme_mobile_v1";
export const LEGACY_THEME_KEY = "app_glass_theme_v1";
export const DESKTOP_MEDIA_QUERY = "(min-width: 768px)";
export const APP_THEME_CHANGE_EVENT = "app-theme-config-change";

export interface ThemeOption {
  id: AppTheme;
  label: string;
  desc: string;
  swatch: string;
  metaColor: string;
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: "sunset",
    label: "Daylight",
    desc: "Slate daylight, white text",
    swatch: "linear-gradient(135deg, #334155 0%, #162032 100%)",
    metaColor: "#1e293b",
  },
  {
    id: "obsidian",
    label: "Obsidian",
    desc: "OLED industrial dark",
    swatch: "linear-gradient(135deg, #38bdf8 0%, #090d16 100%)",
    metaColor: "#090d16",
  },
];

export function isAppTheme(value: unknown): value is AppTheme {
  return value === "sunset" || value === "obsidian";
}

export function getCurrentDeviceProfile(): DeviceThemeProfile {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "desktop";
  }
  return window.matchMedia(DESKTOP_MEDIA_QUERY).matches ? "desktop" : "mobile";
}

function getSystemFallbackTheme(): AppTheme {
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "obsidian" : "sunset";
  }
  return "sunset";
}

export function getDeviceThemeKey(profile: DeviceThemeProfile): string {
  return profile === "desktop" ? DESKTOP_THEME_KEY : MOBILE_THEME_KEY;
}

export function getStoredDeviceTheme(profile: DeviceThemeProfile): AppTheme {
  if (profile === "desktop") {
    return "sunset";
  }
  try {
    const saved = localStorage.getItem(getDeviceThemeKey(profile));
    if (isAppTheme(saved)) return saved;

    const legacy = localStorage.getItem(LEGACY_THEME_KEY);
    if (isAppTheme(legacy)) return legacy;
  } catch {
    // ignore storage access issues
  }
  return getSystemFallbackTheme();
}

export function applyAppTheme(theme: AppTheme): void {
  if (typeof document === "undefined") return;
  const isDesktop = getCurrentDeviceProfile() === "desktop";
  const resolvedTheme: AppTheme = isDesktop ? "sunset" : theme;
  const resolvedDark = resolvedTheme === "obsidian";
  document.documentElement.classList.toggle("dark", resolvedDark);
  document.documentElement.setAttribute("data-glass-theme", resolvedTheme);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute(
      "content",
      isDesktop ? "#1e293b" : resolvedDark ? "#060c18" : "#000000"
    );
  }
}

export function saveDeviceTheme(profile: DeviceThemeProfile, theme: AppTheme): void {
  const nextTheme: AppTheme = profile === "desktop" ? "sunset" : theme;
  try {
    localStorage.setItem(getDeviceThemeKey(profile), nextTheme);
  } catch {
    // ignore storage access issues
  }

  if (profile === getCurrentDeviceProfile()) {
    applyAppTheme(nextTheme);
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(APP_THEME_CHANGE_EVENT, { detail: { profile, theme: nextTheme } })
    );
  }
}
