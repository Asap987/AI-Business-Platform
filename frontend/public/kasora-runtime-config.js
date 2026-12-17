// The standard browser app uses its build-time API URL. The packaged desktop
// gateway intercepts this path and provides its own no-store runtime settings.
window.__KASORA_RUNTIME_CONFIG__ = window.__KASORA_RUNTIME_CONFIG__ || null;
