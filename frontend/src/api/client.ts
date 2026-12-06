import type { ApiErrorEnvelope, DatasetResponse } from "./types";

export const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "") || "/api";

export interface ClientRequestTelemetry {
  requestId: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  timestamp: string;
  errorCode?: string;
}

const MAX_TELEMETRY_ITEMS = 40;
const telemetryBuffer: ClientRequestTelemetry[] = [];
const telemetryListeners = new Set<() => void>();

function recordTelemetry(entry: ClientRequestTelemetry) {
  telemetryBuffer.unshift(entry);
  if (telemetryBuffer.length > MAX_TELEMETRY_ITEMS) {
    telemetryBuffer.length = MAX_TELEMETRY_ITEMS;
  }
  telemetryListeners.forEach((listener) => listener());
}

export function getRecentRequestTelemetry(): ClientRequestTelemetry[] {
  return [...telemetryBuffer];
}

export function subscribeRequestTelemetry(listener: () => void): () => void {
  telemetryListeners.add(listener);
  return () => telemetryListeners.delete(listener);
}

export function generateRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `ui-${crypto.randomUUID().slice(0, 16)}`;
  }
  return `ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export class QuantaApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown> | unknown[] | null;
  readonly requestId: string;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    details?: Record<string, unknown> | unknown[] | null;
    requestId: string;
  }) {
    super(params.message);
    this.name = "QuantaApiError";
    this.status = params.status;
    this.code = params.code;
    this.details = params.details ?? null;
    this.requestId = params.requestId;
  }
}

function parseErrorEnvelope(
  rawText: string,
  status: number,
  fallbackRequestId: string,
): QuantaApiError {
  if (rawText) {
    try {
      const parsed = JSON.parse(rawText) as Partial<ApiErrorEnvelope>;
      if (parsed.error && typeof parsed.error === "object") {
        return new QuantaApiError({
          status,
          code: parsed.error.code || `http_${status}`,
          message: parsed.error.message || `Request failed with status ${status}.`,
          details: parsed.error.details ?? null,
          requestId: parsed.error.request_id || fallbackRequestId,
        });
      }
    } catch {
      // Never leak raw HTML or unparsed 500 bodies.
    }
  }

  return new QuantaApiError({
    status,
    code: status >= 500 ? "internal_error" : `http_${status}`,
    message:
      status === 503
        ? "Quanta backend is temporarily unavailable."
        : status >= 500
          ? "An unexpected server error occurred. Retry or inspect the request ID."
          : `Request failed with status ${status}.`,
    details: null,
    requestId: fallbackRequestId,
  });
}

export async function requestJson<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const clientRequestId = generateRequestId();
  const method = (init.method || "GET").toUpperCase();
  const headers = new Headers(init.headers);
  headers.set("X-Request-ID", clientRequestId);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const startedAt = performance.now();
  const url = `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;

  let response: Response;
  try {
    response = await fetch(url, { ...init, headers });
  } catch {
    const durationMs = Math.round(performance.now() - startedAt);
    recordTelemetry({
      requestId: clientRequestId,
      method,
      path,
      status: 0,
      durationMs,
      timestamp: new Date().toISOString(),
      errorCode: "network_error",
    });
    throw new QuantaApiError({
      status: 0,
      code: "network_error",
      message: "Unable to reach the Quanta API. Check that the backend service is running.",
      requestId: clientRequestId,
    });
  }

  const durationMs = Math.round(performance.now() - startedAt);
  const resolvedRequestId = response.headers.get("X-Request-ID") || clientRequestId;

  if (!response.ok) {
    const rawText = await response.text().catch(() => "");
    const apiError = parseErrorEnvelope(rawText, response.status, resolvedRequestId);
    recordTelemetry({
      requestId: apiError.requestId,
      method,
      path,
      status: response.status,
      durationMs,
      timestamp: new Date().toISOString(),
      errorCode: apiError.code,
    });
    throw apiError;
  }

  recordTelemetry({
    requestId: resolvedRequestId,
    method,
    path,
    status: response.status,
    durationMs,
    timestamp: new Date().toISOString(),
  });

  return (await response.json()) as T;
}

export interface UploadDatasetParams {
  file: File;
  name: string;
  description?: string;
  onProgress?: (percent: number) => void;
}

export function uploadDataset({
  file,
  name,
  description,
  onProgress,
}: UploadDatasetParams): Promise<DatasetResponse> {
  const clientRequestId = generateRequestId();
  const startedAt = performance.now();
  const path = "/datasets";
  const url = `${API_BASE_URL}${path}`;

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url, true);
    xhr.setRequestHeader("X-Request-ID", clientRequestId);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      const durationMs = Math.round(performance.now() - startedAt);
      const resolvedRequestId =
        xhr.getResponseHeader("X-Request-ID") || clientRequestId;

      if (xhr.status >= 200 && xhr.status < 300) {
        recordTelemetry({
          requestId: resolvedRequestId,
          method: "POST",
          path,
          status: xhr.status,
          durationMs,
          timestamp: new Date().toISOString(),
        });
        try {
          resolve(JSON.parse(xhr.responseText) as DatasetResponse);
        } catch {
          reject(
            new QuantaApiError({
              status: xhr.status,
              code: "invalid_response",
              message: "Received malformed JSON from dataset ingestion endpoint.",
              requestId: resolvedRequestId,
            }),
          );
        }
        return;
      }

      const apiError = parseErrorEnvelope(
        xhr.responseText,
        xhr.status,
        resolvedRequestId,
      );
      recordTelemetry({
        requestId: apiError.requestId,
        method: "POST",
        path,
        status: xhr.status,
        durationMs,
        timestamp: new Date().toISOString(),
        errorCode: apiError.code,
      });
      reject(apiError);
    };

    xhr.onerror = () => {
      const durationMs = Math.round(performance.now() - startedAt);
      recordTelemetry({
        requestId: clientRequestId,
        method: "POST",
        path,
        status: 0,
        durationMs,
        timestamp: new Date().toISOString(),
        errorCode: "network_error",
      });
      reject(
        new QuantaApiError({
          status: 0,
          code: "network_error",
          message: "Upload failed due to a network error.",
          requestId: clientRequestId,
        }),
      );
    };

    const formData = new FormData();
    formData.append("file", file);
    formData.append("name", name.trim());
    if (description && description.trim()) {
      formData.append("description", description.trim());
    }
    xhr.send(formData);
  });
}
