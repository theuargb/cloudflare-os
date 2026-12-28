// The coded errors of ModelRunner. A caller gets a stable `.code` and a generic message; what the
// provider answered (status and text) goes to the log only, because the caller may show the
// message to a person.
import type { ModelHandle } from "./ai-models.js";
import { httpStatusFromError } from "./ai-invoke.js";
import { createWorkshopLogger } from "./observability";

const logger = createWorkshopLogger("workshop.model-runner");

const AI_ERROR_CODES = ["AI_UNAVAILABLE", "AI_LIMIT", "AI_INPUT_REJECTED"] as const;
export type AiErrorCode = (typeof AI_ERROR_CODES)[number];
export type AiError = Error & { code: AiErrorCode };

/** Statuses that blame the request itself; any other 4xx (key, access, model name) is the setup's. */
const INPUT_STATUSES = new Set([400, 413, 415, 422]);

/** Provider text kept in the log. */
const MAX_PROVIDER_TEXT = 500;

/** An error carrying the stable `.code` that ModelRunner callers branch on. */
export function aiError(code: AiErrorCode, message: string): AiError {
  return Object.assign(new Error(message), { code });
}

/** Whether `error` is already coded; provider and DOM errors have a `code` of their own. */
export function isAiError(error: unknown): error is AiError {
  return error instanceof Error && "code" in error &&
      (AI_ERROR_CODES as readonly unknown[]).includes(error.code);
}

/** One provider request, as the log names it. */
export type AiRequest = { operation: "run" | "decide" | "extract" | "toMarkdown"; modelId?: string };

/** Log what the provider answered to a failed request and return the coded error for the caller. */
export function providerFailure(
    request: AiRequest, text: string, response?: ModelHandle["lastResponse"]): AiError {
  const statusCode = httpStatusFromError(text, response);
  logger.warn("an AI model request failed", {
    event: "model-runner.request.failed",
    ...request,
    ...(statusCode !== undefined && { statusCode }),
    error: new Error(text.slice(0, MAX_PROVIDER_TEXT)),
  });
  if (statusCode === 429) return aiError("AI_LIMIT", "AI rate limit exceeded.");
  if (statusCode !== undefined && INPUT_STATUSES.has(statusCode)) {
    return aiError("AI_INPUT_REJECTED", "AI input rejected.");
  }
  return aiError("AI_UNAVAILABLE", "The AI request failed.");
}

/** A coded error as it is; anything else a request threw is logged and coded. */
export function codedFailure(request: AiRequest, error: unknown): AiError {
  if (isAiError(error)) return error;
  return providerFailure(request, error instanceof Error ? error.message : String(error));
}
