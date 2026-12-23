const rawVersion =
  typeof __APP_VERSION__ !== "undefined" && __APP_VERSION__ ? __APP_VERSION__ : "4.26";

export const APP_VERSION = String(rawVersion).replace(/^v/i, "");
export const APP_VERSION_LABEL = `v${APP_VERSION}`;



