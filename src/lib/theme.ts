export type AppTheme = "sunset" | "obsidian";
export type DesktopTheme = "slate" | "black";
export type DeviceThemeProfile = "desktop" | "mobile";

export const DESKTOP_THEME_KEY = "app_theme_desktop_v1";
export const MOBILE_THEME_KEY = "app_theme_mobile_v1";
export const LEGACY_THEME_KEY = "app_glass_theme_v1";
export const DESKTOP_MEDIA_QUERY = "(min-width: 768px)";
export const APP_THEME_CHANGE_EVENT = "app-theme-config-change";
export const DESKTOP_THEME_ATTR = "data-desktop-theme";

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

export const DESKTOP_THEME_OPTIONS: {
  id: DesktopTheme;
  label: string;
  desc: string;
  swatch: string;
}[] = [
  {
    id: "black",
    label: "Pure Black",
    desc: "Default — Full black (#000000), white text",
    swatch: "#000000",
  },
  {
    id: "slate",
    label: "Slate Daylight",
    desc: "Deep slate background, white text",
    swatch: "linear-gradient(135deg, #334155 0%, #162032 100%)",
  },
];

export function isAppTheme(value: unknown): value is AppTheme {
  return value === "sunset" || value === "obsidian";
}

export function isDesktopTheme(value: unknown): value is DesktopTheme {
  return value === "slate" || value === "black";
}

export function getStoredDesktopTheme(): DesktopTheme {
  try {
    const saved = localStorage.getItem(DESKTOP_THEME_KEY);
    if (isDesktopTheme(saved)) return saved;
  } catch {
    // ignore storage access issues
  }
  return "black";
}

export function saveDesktopTheme(theme: DesktopTheme): void {
  try {
    localStorage.setItem(DESKTOP_THEME_KEY, theme);
  } catch {
    // ignore storage access issues
  }

  if (getCurrentDeviceProfile() === "desktop") {
    applyAppTheme("sunset");
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(APP_THEME_CHANGE_EVENT, { detail: { profile: "desktop", theme } })
    );
  }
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
  const desktopTheme = getStoredDesktopTheme();
  if (isDesktop) {
    document.documentElement.setAttribute(DESKTOP_THEME_ATTR, desktopTheme);
  } else {
    document.documentElement.removeAttribute(DESKTOP_THEME_ATTR);
  }
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute(
      "content",
      isDesktop
        ? desktopTheme === "black"
          ? "#000000"
          : "#1e293b"
        : resolvedDark
        ? "#060c18"
        : "#000000"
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
