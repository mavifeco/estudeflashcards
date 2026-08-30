// src/utils/analytics.js
// Funções de leitura e persistência do consentimento de analytics

const CONSENT_KEY = "analytics_consent";

export function readAnalyticsConsent() {
  try {
    const ls = localStorage.getItem(CONSENT_KEY);
    if (ls === "granted" || ls === "denied") return ls;
  } catch {
    // ignore localStorage failures
  }

  const raw = document.cookie || "";
  const item = raw
    .split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(`${CONSENT_KEY}=`));

  if (!item) return "unknown";
  const val = decodeURIComponent(item.split("=")[1] || "");
  return val === "granted" || val === "denied" ? val : "unknown";
}

export function persistAnalyticsConsent(value) {
  try {
    localStorage.setItem(CONSENT_KEY, value);
  } catch {
    // ignore localStorage failures
  }

  const maxAge = 60 * 60 * 24 * 365;
  document.cookie = `${CONSENT_KEY}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/; SameSite=Lax`;
}