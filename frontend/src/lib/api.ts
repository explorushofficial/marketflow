export interface ApiErrorDetail {
  code: string;
  message: string;
  details: Record<string, unknown>;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
  maxRetries?: number;
}

type TokenProvider = () => Promise<string | null>;
type UnauthorizedHandler = () => void | Promise<void>;
type WakingHandler = (waking: boolean) => void;

const DEFAULT_TIMEOUT_MS = 65_000; // >= 60s for Render free-tier cold starts
const DEFAULT_MAX_RETRIES = 3;

export class ApiClient {
  private readonly baseUrl: string;
  private getToken: TokenProvider = async () => null;
  private onUnauthorized: UnauthorizedHandler = () => {};
  private onWakingChange: WakingHandler = () => {};

  constructor(baseUrl?: string) {
    this.baseUrl = (baseUrl || import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000").replace(
      /\/+$/,
      ""
    );
  }

  public configureAuth(getToken: TokenProvider, onUnauthorized: UnauthorizedHandler): void {
    this.getToken = getToken;
    this.onUnauthorized = onUnauthorized;
  }

  public configureWakingListener(listener: WakingHandler): void {
    this.onWakingChange = listener;
  }

  public async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const method = options.method ?? "GET";
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const maxRetries = options.maxRetries ?? (method === "GET" ? DEFAULT_MAX_RETRIES : 1);
    const url = `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;

    let attempt = 0;
    let wakingNotified = false;

    const slowTimer = setTimeout(() => {
      wakingNotified = true;
      this.onWakingChange(true);
    }, 2500);

    try {
      while (true) {
        attempt += 1;
        const token = await this.getToken();
        const headers: Record<string, string> = {
          ...(options.headers ?? {}),
        };
        if (token) {
          headers["Authorization"] = `Bearer ${token}`;
        }

        const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
        if (!isFormData && options.body !== undefined && !headers["Content-Type"]) {
          headers["Content-Type"] = "application/json";
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
        const onExternalAbort = () => controller.abort();
        if (options.signal) {
          if (options.signal.aborted) {
            clearTimeout(timeoutId);
            throw new DOMException("Aborted", "AbortError");
          }
          options.signal.addEventListener("abort", onExternalAbort, { once: true });
        }

        try {
          const response = await fetch(url, {
            method,
            headers,
            body:
              options.body === undefined
                ? undefined
                : isFormData
                  ? (options.body as FormData)
                  : JSON.stringify(options.body),
            signal: controller.signal,
          });
          clearTimeout(timeoutId);

          if (response.status === 401) {
            await this.onUnauthorized();
            const parsed = await this.parseError(response);
            throw new ApiError(401, parsed.code, parsed.message, parsed.details);
          }

          if (response.status >= 500 && attempt <= maxRetries) {
            if (!wakingNotified) {
              wakingNotified = true;
              this.onWakingChange(true);
            }
            await this.sleepWithBackoff(attempt, options.signal);
            continue;
          }

          if (!response.ok) {
            const parsed = await this.parseError(response);
            throw new ApiError(response.status, parsed.code, parsed.message, parsed.details);
          }

          if (response.status === 204) {
            return undefined as T;
          }
          return (await response.json()) as T;
        } catch (err) {
          clearTimeout(timeoutId);
          if (options.signal?.aborted) {
            throw err;
          }
          const isRetryableNetwork =
            err instanceof TypeError ||
            (err instanceof DOMException && err.name === "AbortError");
          if (isRetryableNetwork && attempt <= maxRetries) {
            if (!wakingNotified) {
              wakingNotified = true;
              this.onWakingChange(true);
            }
            await this.sleepWithBackoff(attempt, options.signal);
            continue;
          }
          if (err instanceof ApiError) {
            throw err;
          }
          if (err instanceof DOMException && err.name === "AbortError") {
            throw new ApiError(
              504,
              "REQUEST_TIMEOUT",
              "Server is taking too long to respond (cold start or network timeout). Please retry."
            );
          }
          throw new ApiError(
            0,
            "NETWORK_ERROR",
            "Unable to reach the MARKETFLOW API. Check your connection or wait for the server to wake up."
          );
        } finally {
          if (options.signal) {
            options.signal.removeEventListener("abort", onExternalAbort);
          }
        }
      }
    } finally {
      clearTimeout(slowTimer);
      if (wakingNotified) {
        this.onWakingChange(false);
      }
    }
  }

  private async parseError(response: Response): Promise<ApiErrorDetail> {
    try {
      const json = (await response.json()) as { error?: Partial<ApiErrorDetail> };
      if (json && json.error) {
        return {
          code: json.error.code || `HTTP_${response.status}`,
          message: json.error.message || response.statusText || "Request failed.",
          details: json.error.details || {},
        };
      }
    } catch {
      // Fall through to generic message
    }
    return {
      code: `HTTP_${response.status}`,
      message: response.statusText || "Request failed.",
      details: {},
    };
  }

  private sleepWithBackoff(attempt: number, signal?: AbortSignal): Promise<void> {
    const delayMs = Math.min(1000 * Math.pow(2, attempt - 1), 8000);
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      const timer = setTimeout(resolve, delayMs);
      signal?.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(new DOMException("Aborted", "AbortError"));
        },
        { once: true }
      );
    });
  }
}

export const apiClient = new ApiClient();
