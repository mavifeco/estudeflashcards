// src/api/client.js
// API client with automatic retry and error handling

const DEFAULT_TIMEOUT = 30000;
const MAX_RETRIES = 3;
const RETRY_DELAY_BASE = 1000;

/**
 * Sleep utility for retry delays
 */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Calculate exponential backoff delay
 */
const getRetryDelay = (attempt) => RETRY_DELAY_BASE * Math.pow(2, attempt - 1);

/**
 * Base fetch wrapper with retry logic
 */
async function fetchWithRetry(url, options = {}, retryCount = 0) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...options.headers,
      },
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const error = new Error(errorData.error || `HTTP ${response.status}`);
      error.status = response.status;
      error.data = errorData;

      // Retry on network errors or 5xx
      if (retryCount < MAX_RETRIES && (response.status >= 500 || errorData.retryable)) {
        await sleep(getRetryDelay(retryCount + 1));
        return fetchWithRetry(url, options, retryCount + 1);
      }

      throw error;
    }

    return response;
  } catch (err) {
    clearTimeout(timeoutId);

    if (err.name === "AbortError") {
      throw new Error(`Timeout after ${DEFAULT_TIMEOUT / 1000}s`);
    }

    if (retryCount < MAX_RETRIES && err.status !== 401 && err.status !== 403) {
      await sleep(getRetryDelay(retryCount + 1));
      return fetchWithRetry(url, options, retryCount + 1);
    }

    throw err;
  }
}

/**
 * API client object
 */
export const apiClient = {
  /**
   * Generate flashcards from text
   */
  async generate(payload, subject, subcats, sourceType = "raw_input") {
    const response = await fetchWithRetry("/api/generate", {
      method: "POST",
      body: JSON.stringify({ payload, subject, subcats, sourceType }),
    });
    return response.json();
  },

  /**
   * Explain legal text with SSE streaming
   */
  async explain(payload, materia, onProgress, onResult, onError) {
    const response = await fetchWithRetry("/api/explain", {
      method: "POST",
      body: JSON.stringify({ payload, materia }),
    });

    const contentType = response.headers.get("content-type") || "";

    if (contentType.includes("text/event-stream")) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const payload = line.slice(6).trim();
          if (payload === "[DONE]") return;

          try {
            const evt = JSON.parse(payload);
            if (evt.error) {
              onError?.(new Error(evt.error));
              continue;
            }
            if (evt.progress !== undefined) {
              onProgress?.(evt.progress, evt.message);
            }
            if (evt.result) {
              onResult?.(evt.result);
            }
          } catch {
            // Ignore parse errors for partial updates
          }
        }
      }
    } else {
      const data = await response.json();
      onResult?.(data);
    }
  },

  /**
   * Sync data with cloud
   */
  async syncGet() {
    const response = await fetchWithRetry("/api/sync", { method: "GET" });
    return response.json();
  },

  async syncPost(data) {
    const response = await fetchWithRetry("/api/sync", {
      method: "POST",
      body: JSON.stringify(data),
    });
    return response.json();
  },

  /**
   * Get feature flags
   */
  async getFlags() {
    const response = await fetchWithRetry("/api/flags", { method: "GET" });
    return response.json();
  },

  /**
   * Get AI estimate
   */
  async getAiEstimate() {
    const response = await fetchWithRetry("/api/metrics/estimate", { method: "GET" });
    return response.json();
  },

  /**
   * Get AI operations summary
   */
  async getAiOpsSummary(windowHours = 24) {
    const response = await fetchWithRetry(`/api/metrics/summary?windowHours=${windowHours}`, { method: "GET" });
    return response.json();
  },

  /**
   * Activate license key
   */
  async activateKey(key) {
    const response = await fetchWithRetry("/api/activate", {
      method: "POST",
      body: JSON.stringify({ key }),
    });
    return response.json();
  },

  async getActivationStatus() {
    const response = await fetchWithRetry("/api/activate", { method: "GET" });
    return response.json();
  },

  async deleteKey() {
    const response = await fetchWithRetry("/api/activate", { method: "DELETE" });
    return response.json();
  },
};

export default apiClient;