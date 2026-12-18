// Technical details about the phone and browser, to find compatibility problems.
// No personal data: no location, contacts, phone number or IMEI. Just make/model, system and browser versions.

export type DeviceInfo = {
  summary: string;      // e.g. "Samsung SM-S918B · Android 14 · Chrome 131"
  model: string;        // "SM-S918B", "iPhone" (Apple doesn't share the exact model)
  os: string;           // "Android", "iOS", "Windows", "macOS"
  osVersion: string;
  browser: string;      // "Chrome", "Safari", "Samsung Internet", "Edge", "Firefox"
  browserVersion: string;
  installed: boolean;   // opened from the home-screen icon
  screen: string;       // "412×915 @2.6x"
  memoryGB: number | null;
  cores: number | null;
  network: string;      // "4g", "3g", "wifi?" (if the browser tells)
  language: string;
  camera: boolean;      // browser can open the camera directly
  ua: string;
};

type UAData = {
  getHighEntropyValues?: (h: string[]) => Promise<{ model?: string; platform?: string; platformVersion?: string; fullVersionList?: { brand: string; version: string }[] }>;
};

function fromUA(ua: string) {
  let os = "Other", osVersion = "", browser = "Other", browserVersion = "", model = "";
  let m: RegExpMatchArray | null;
  if ((m = ua.match(/Android\s([\d.]+)/))) {
    os = "Android"; osVersion = m[1];
    const mm = ua.match(/Android[^;)]*;\s*([^;)]+?)(?:\sBuild|\))/);
    if (mm && mm[1] !== "K") model = mm[1].trim();
  } else if ((m = ua.match(/(iPhone|iPad|iPod).*?OS\s([\d_]+)/))) {
    os = "iOS"; osVersion = m[2].replace(/_/g, "."); model = m[1];
  } else if ((m = ua.match(/Windows NT\s([\d.]+)/))) {
    os = "Windows"; osVersion = m[1] === "10.0" ? "10/11" : m[1];
  } else if ((m = ua.match(/Mac OS X\s([\d_]+)/))) {
    os = navigator.maxTouchPoints > 1 ? "iOS" : "macOS"; osVersion = m[1].replace(/_/g, ".");
    if (os === "iOS") model = "iPad";
  }
  const rules: [RegExp, string][] = [
    [/SamsungBrowser\/([\d.]+)/, "Samsung Internet"], [/EdgA?\/([\d.]+)/, "Edge"], [/OPR\/([\d.]+)/, "Opera"],
    [/CriOS\/([\d.]+)/, "Chrome"], [/FxiOS\/([\d.]+)/, "Firefox"], [/Firefox\/([\d.]+)/, "Firefox"],
    [/Chrome\/([\d.]+)/, "Chrome"], [/Version\/([\d.]+).*Safari/, "Safari"],
  ];
  for (const [re, name] of rules) { const r = ua.match(re); if (r) { browser = name; browserVersion = r[1]; break; } }
  if (/; wv\)/.test(ua)) browser += " (in-app)";
  return { os, osVersion, browser, browserVersion, model };
}

export async function getDeviceInfo(): Promise<DeviceInfo> {
  const ua = navigator.userAgent;
  const d = fromUA(ua);
  // Chrome on Android hides the real model and version in the user agent; ask for them properly.
  try {
    const uad = (navigator as unknown as { userAgentData?: UAData }).userAgentData;
    if (uad?.getHighEntropyValues) {
      const h = await uad.getHighEntropyValues(["model", "platform", "platformVersion", "fullVersionList"]);
      if (h.model) d.model = h.model;
      if (h.platform === "Android" && h.platformVersion) d.osVersion = h.platformVersion.split(".")[0];
      if (h.platform === "Windows" && h.platformVersion) d.osVersion = +h.platformVersion.split(".")[0] >= 13 ? "11" : "10";
      const b = h.fullVersionList?.find((x) => /Chrome|Edge|Opera|Samsung/i.test(x.brand) && !/Chromium/i.test(x.brand));
      if (b && d.browser.startsWith("Chrome")) d.browserVersion = b.version;
    }
  } catch { /* older browsers */ }
  const nav = navigator as unknown as { deviceMemory?: number; connection?: { effectiveType?: string; type?: string } };
  const installed = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
  const screenS = `${screen.width}×${screen.height} @${Math.round(devicePixelRatio * 10) / 10}x`;
  const brand = /^SM-/.test(d.model) ? "Samsung " : "";
  const summary = [brand + (d.model || d.os), `${d.os} ${d.osVersion}`.trim(), `${d.browser} ${d.browserVersion.split(".")[0]}`.trim()]
    .filter(Boolean).join(" · ") + (installed ? " · installed" : "");
  return {
    summary, model: d.model, os: d.os, osVersion: d.osVersion, browser: d.browser, browserVersion: d.browserVersion,
    installed, screen: screenS, memoryGB: nav.deviceMemory ?? null, cores: navigator.hardwareConcurrency || null,
    network: nav.connection?.effectiveType || nav.connection?.type || "", language: navigator.language,
    camera: !!navigator.mediaDevices?.getUserMedia, ua: ua.slice(0, 300),
  };
}

/** One readable line block for the admin page. */
export function deviceLines(d?: Partial<DeviceInfo> | null): string[] {
  if (!d) return [];
  return [
    d.summary || "",
    [d.screen && `Screen ${d.screen}`, d.memoryGB && `${d.memoryGB} GB RAM`, d.cores && `${d.cores} cores`, d.network && `network ${d.network}`, d.language].filter(Boolean).join(" · "),
  ].filter(Boolean);
}
