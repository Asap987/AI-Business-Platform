/**
 * Central API configuration. Every backend URL in the app is built from these
 * values; components must never hardcode a host or path prefix.
 */

type KasoraRuntimeConfig = { desktop: boolean; apiBaseUrl: string; apiPrefix: string; apiTimeoutMs: number };

declare global {
  interface Window { __KASORA_RUNTIME_CONFIG__?: KasoraRuntimeConfig | null }
}

const runtimeConfig = typeof window !== "undefined" ? window.__KASORA_RUNTIME_CONFIG__ : undefined;
const rawBaseUrl = runtimeConfig?.apiBaseUrl ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";
const rawPrefix = runtimeConfig?.apiPrefix ?? process.env.NEXT_PUBLIC_API_PREFIX ?? "/api/v1";
const rawTimeout = Number(runtimeConfig?.apiTimeoutMs ?? process.env.NEXT_PUBLIC_API_TIMEOUT_MS ?? 15000);

export const IS_DESKTOP_RUNTIME = runtimeConfig?.desktop === true;

export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, "");

export const API_PREFIX = rawPrefix === "" ? "" : `/${rawPrefix.replace(/^\/+|\/+$/g, "")}`;

export const API_TIMEOUT_MS =
  Number.isFinite(rawTimeout) && rawTimeout > 0 ? rawTimeout : 15000;

export const APP_NAME = "KASORA AI";
