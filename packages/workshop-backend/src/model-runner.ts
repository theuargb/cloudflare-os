import { WorkerEntrypoint } from "cloudflare:workers";
import { validateRpc } from "capnweb-validate";
import type { AssistantMessage, AssistantMessageEventStream, Context, Message } from "@earendil-works/pi-ai";
import {
  DECISION_MODELS, EXTRACTION_MODELS, type DecideRequest, type DecideResult,
  type ExtractRequest, type ExtractResult, type ModelRunRequest, type ModelRunResult, type ModelStreamEvent,
  type RunnerModel, type ToMarkdownRequest, type ToMarkdownResult,
} from "@gadgets/workshop-shared/model-runner";
import type { AiChatAuthorInfo } from "@gadgets/workshop-shared/api";
import { modelKind } from "@gadgets/workshop-shared/api";
import { getAiGatewayConfig, getGatewayModels, type AiGatewayConfig, type GatewayModels } from "./ai-gateway.js";
import { getModel, type ModelHandle, type ModelStreamOptions } from "./ai-models.js";
import { decodeJevResponse } from "./jev-response.js";
import { decodeExtractionResponse } from "./extraction-response.js";
import { aiError, codedFailure, providerFailure, type AiRequest } from "./model-runner-errors.js";
import { createWorkshopLogger } from "./observability";

const logger = createWorkshopLogger("workshop.model-runner");

/** Attribution for the model handles built only to read a model's capabilities. */
const LIST_INITIATOR: AiChatAuthorInfo = { type: "agent", id: "model-runner", name: "Model runner" };

/** Private service binding for Platform Foundation's bounded, deployment-configured AI requests. */
@validateRpc()
export class ModelRunner extends WorkerEntrypoint<Cloudflare.Env> {
  /** The deployment's AI Gateway models, or an AI_UNAVAILABLE error when there are none to offer. */
  async #models(): Promise<GatewayModels> {
    let models: GatewayModels | null;
    try {
      models = await getGatewayModels(this.env);
    } catch (error) {
      logger.error("failed to read the AI model table", {
        event: "model-runner.models.failed", error,
      });
      throw aiError("AI_UNAVAILABLE", "AI Gateway is unavailable.");
    }
    if (!models) throw aiError("AI_UNAVAILABLE", "AI Gateway is unavailable.");
    return models;
  }

  /**
   * List deployment-enabled and hidden AI Gateway models (hidden ones flagged), generative and
   * decision; labels contain no provider credentials. A generative model is `multimodal` when the
   * Workshop's own runtime view of it accepts images.
   */
  async listModels(): Promise<RunnerModel[]> {
    let models: GatewayModels | null;
    try {
      models = await getGatewayModels(this.env);
    } catch {
      models = null;
    }
    if (!models) throw new Error("The AI model catalog is unavailable.");

    let result: RunnerModel[] = [];
    for (let { id, name, mode } of models.all) {
      if (mode !== "enabled" && mode !== "hidden") continue;
      if (modelKind(models.get(id)!.provider, id) !== "language") continue;
      try {
        let { model } = getModel(this.env, models.runConfig(id)!, LIST_INITIATOR);
        result.push({
          id, label: name, kind: "generative",
          input: model.input.includes("image") ? "multimodal" : "text",
          ...(mode === "hidden" && { hidden: true as const }),
        });
      } catch {
        // A model the Workshop itself cannot run is not offered.
      }
    }
    for (let [provider, catalog] of Object.entries(DECISION_MODELS)) {
      if (!models.providers.has(provider)) continue;
      for (let [id, { name, input }] of Object.entries(catalog)) {
        result.push({ id, label: name, kind: "decision", input });
      }
    }
    for (let [provider, catalog] of Object.entries(EXTRACTION_MODELS)) {
      if (!models.providers.has(provider)) continue;
      for (let [id, { name, input }] of Object.entries(catalog)) {
        result.push({ id, label: name, kind: "extraction", input });
      }
    }
    return result;
  }

  /**
   * Run a decision model: evaluate one `state` against typed questions and return calibrated
   * answers. Runs the Workers AI model through the gateway (binding transport when available,
   * else HTTPS with the API token). Errors carry stable `.code`: AI_UNAVAILABLE, AI_LIMIT,
   * AI_INPUT_REJECTED — like `run`.
   */
  async decide(req: DecideRequest): Promise<DecideResult> {
    const questionCount = req?.questions ? Object.keys(req.questions).length : 0;
    if (!req?.modelId?.trim() || !questionCount || questionCount > 64 ||
        !req.initiator?.actorId?.trim()) {
      throw aiError("AI_INPUT_REJECTED", "Invalid AI decision request.");
    }

    let models = await this.#models();
    let configured = Object.entries(DECISION_MODELS).some(([provider, catalog]) =>
        models.providers.has(provider) && Object.hasOwn(catalog, req.modelId));
    if (!configured) {
      throw aiError("AI_UNAVAILABLE", "The requested decision model is unavailable.");
    }

    const metadata = { tool: "decide", automated: true, actor: req.initiator.actorId };
    const input = { state: req.state, questions: req.questions };
    const binding = models.gateway.binding;
    let raw: unknown;
    try {
      raw = binding
          ? await binding.run(req.modelId, input, { gateway: { id: models.gateway.gateway, metadata } })
          : await runWorkersAiOverHttps(models.gateway, req.modelId, input, metadata);
    } catch (error) {
      throw codedFailure({ operation: "decide", modelId: req.modelId }, error);
    }
    return decodeJevResponse(raw, req.questions);
  }

  /** Extract typed fields from text and optional images through Workers AI. */
  async extract(req: ExtractRequest): Promise<ExtractResult> {
    const names = req?.fields ? Object.keys(req.fields) : [];
    if (!req?.modelId?.trim() || !req.initiator?.actorId?.trim() || !names.length ||
        names.some(name => !/^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/.test(name)) ||
        (req.images?.length ?? 0) > 4 || (!req.state?.trim() && !req.images?.length)) {
      throw aiError("AI_INPUT_REJECTED", "Invalid AI extraction request.");
    }
    const models = await this.#models();
    const configured = Object.entries(EXTRACTION_MODELS).some(([provider, catalog]) =>
      models.providers.has(provider) && Object.hasOwn(catalog, req.modelId));
    if (!configured) {
      throw aiError("AI_UNAVAILABLE", "The requested extraction model is unavailable.");
    }
    const fields = Object.fromEntries(Object.entries(req.fields).map(([name, spec]) => {
      const { nullThreshold, ...field } = spec;
      return [name, { ...field, ...(nullThreshold !== undefined && { null_threshold: nullThreshold }) }];
    }));
    const input = {
      model: "clairic", state: req.state, fields,
      ...(req.images && { images: req.images.map(image => ({
        content_type: image.contentType, base64: image.base64,
      })) }),
      ...(req.referenceDate !== undefined && { reference_date: req.referenceDate }),
    };
    const metadata = { tool: "extract", automated: true, actor: req.initiator.actorId };
    const binding = models.gateway.binding;
    let raw: unknown;
    try {
      raw = binding
          ? await binding.run(req.modelId, input, { gateway: { id: models.gateway.gateway, metadata } })
          : await runWorkersAiOverHttps(models.gateway, req.modelId, input, metadata);
    } catch (error) {
      throw codedFailure({ operation: "extract", modelId: req.modelId }, error);
    }
    return decodeExtractionResponse(raw, req.fields);
  }

  /**
   * Convert a document (PDF text layer, DOCX, XLSX, HTML, images, ...) to Markdown via the
   * Workers AI binding's toMarkdown conversion, giving text-only decision models a state for
   * files. Requires the WORKERS_AI binding; without it the call fails with AI_UNAVAILABLE.
   */
  async toMarkdown(req: ToMarkdownRequest): Promise<ToMarkdownResult> {
    if (!req?.name?.trim() || !req.mime || !req.bytes?.length) {
      throw aiError("AI_INPUT_REJECTED", "Invalid document for Markdown conversion.");
    }
    const binding = this.env.WORKERS_AI;
    if (!binding) throw aiError("AI_UNAVAILABLE", "The Workers AI binding is unavailable.");
    let result: ConversionResponse;
    try {
      const gateway = getAiGatewayConfig(this.env);
      const options = gateway?.sameAccountGateway
          ? { gateway: {
              id: gateway.sameAccountGateway,
              metadata: { tool: "toMarkdown", automated: true },
            } }
          : undefined;
      result = await binding.toMarkdown(
        { name: req.name, blob: new Blob([req.bytes], { type: req.mime }) }, options);
    } catch (error) {
      throw codedFailure({ operation: "toMarkdown" }, error);
    }
    if (result.format === "error") throw providerFailure({ operation: "toMarkdown" }, result.error);
    return { markdown: result.data };
  }

  /**
   * Run a model request with multimodal messages, optional structured output, and real initiator
   * attribution. Errors carry stable `.code`: AI_UNAVAILABLE, AI_LIMIT, AI_INPUT_REJECTED.
   */
  async run(req: ModelRunRequest): Promise<ModelRunResult> {
    const { handle, context, options } = await this.#prepare(req);
    try {
      const stream = handle.stream(handle.model, context, options);
      return finishRun(await stream.result(), handle, req);
    } catch (error) {
      throw codedFailure(runRequest(req), error);
    }
  }

  /**
   * `run` as UTF-8 NDJSON of `ModelStreamEvent`: text deltas as the model writes them, then one
   * `done` (the same result `run` returns) or `error` line. Request and model errors throw before
   * any stream exists, like `run`; cancelling the stream aborts the model request.
   */
  async stream(req: ModelRunRequest): Promise<ReadableStream<Uint8Array>> {
    const { handle, context, options } = await this.#prepare(req);
    const abort = new AbortController();
    let source: AssistantMessageEventStream;
    try {
      source = handle.stream(handle.model, context, { ...options, signal: abort.signal });
    } catch (error) {
      throw codedFailure(runRequest(req), error);
    }
    return new ReadableStream({
      type: "bytes",
      async start(controller) {
        const send = (event: ModelStreamEvent) => {
          if (abort.signal.aborted) return;
          try {
            controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
          } catch { /* the reader is gone */ }
        };
        try {
          for await (const event of source) {
            if (event.type === "text_delta") send({ type: "text", delta: event.delta });
          }
          const message = await source.result();
          if (abort.signal.aborted) return; // the reader cancelled: nothing failed
          send({ type: "done", result: finishRun(message, handle, req) });
        } catch (error) {
          if (abort.signal.aborted) return;
          const coded = codedFailure(runRequest(req), error);
          send({ type: "error", code: coded.code, message: coded.message });
        }
        if (!abort.signal.aborted) controller.close();
      },
      cancel() {
        abort.abort();
      },
    });
  }

  /** Validate a run request, resolve its model, and build the pi context; throws coded errors. */
  async #prepare(req: ModelRunRequest): Promise<{ handle: ModelHandle; context: Context; options: ModelStreamOptions }> {
    if (!req?.modelId?.trim() || !req.messages?.length || !req.initiator?.actorId?.trim()) {
      throw aiError("AI_INPUT_REJECTED", "Invalid AI request.");
    }

    const configured = (await this.#models()).resolve(req.modelId);
    if (!configured) throw aiError("AI_UNAVAILABLE", "The requested AI model is unavailable.");

    // Build system prompt; inject JSON schema instruction when no native structured output
    let systemPrompt = req.system ?? "";
    if (req.responseSchema) {
      const instruction = "\n\nYou MUST respond with valid JSON matching this schema:\n" +
        JSON.stringify(req.responseSchema) +
        "\nReturn ONLY the JSON object, no markdown fences or other text.";
      systemPrompt = systemPrompt ? systemPrompt + instruction : instruction.trimStart();
    }

    // Convert messages to pi-ai format (ImageContent carries files incl. PDFs)
    const messages: Message[] = req.messages.map((msg) => {
      const parts: Array<{ type: "text"; text: string } | { type: "image"; data: string; mimeType: string }> = [];
      for (const part of msg.parts) {
        if (part.type === "text") {
          parts.push({ type: "text", text: part.text });
        } else {
          const b64 = part.bytes instanceof Uint8Array
            ? Buffer.from(part.bytes).toString("base64")
            : String(part.bytes);
          parts.push({ type: "image", data: b64, mimeType: part.mime });
        }
      }
      const content = parts.length === 1 && parts[0].type === "text" ? parts[0].text : parts;
      return { role: msg.role, content, timestamp: Date.now() } as Message;
    });

    try {
      const handle = getModel(this.env, configured.config, {
        type: "agent",
        id: req.initiator.actorId,
        name: req.initiator.actorId,
      }, { metadata: { source: "model-binding" } });
      return {
        handle,
        context: { systemPrompt: systemPrompt || undefined, messages },
        options: { maxTokens: req.maxOutputTokens, thinking: false },
      };
    } catch (error) {
      throw codedFailure(runRequest(req), error);
    }
  }
}

const encoder = new TextEncoder();

function runRequest(req: ModelRunRequest): AiRequest {
  return { operation: "run", modelId: req.modelId };
}

/** Map a finished pi message to a `ModelRunResult`, or throw the coded error its stop reason means. */
function finishRun(message: AssistantMessage, handle: ModelHandle, req: ModelRunRequest): ModelRunResult {
  if (message.stopReason === "error" || message.stopReason === "aborted") {
    throw providerFailure(runRequest(req), message.errorMessage ?? message.stopReason, handle.lastResponse);
  }

  const text = message.content
    .filter((block): block is { type: "text"; text: string } =>
      typeof block === "object" && "type" in block && block.type === "text")
    .map((block) => block.text)
    .join("");

  // pi Usage: { input, output, cacheRead, cacheWrite, totalTokens, cost }
  const usage = {
    inputTokens: message.usage?.input ?? 0,
    outputTokens: message.usage?.output ?? 0,
  };

  let json: unknown;
  if (req.responseSchema) {
    try {
      const trimmed = text.trim();
      const fenced = trimmed.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?\s*```$/);
      json = JSON.parse(fenced ? fenced[1] : trimmed);
    } catch { /* json stays undefined — caller handles missing structured output */ }
  }

  return { text, json, usage };
}

/**
 * Run a Workers AI request over HTTPS using the configured gateway and human attribution.
 * Both model decoders also accept REST and completed-job envelopes. A failed request throws an
 * error that opens with the HTTP status, which `codedFailure` reads.
 */
async function runWorkersAiOverHttps(
    gateway: AiGatewayConfig,
    modelId: string,
    input: Record<string, unknown>,
    metadata: { tool: string; automated: boolean; actor: string },
): Promise<unknown> {
  const response = await fetch(
      "https://api.cloudflare.com/client/v4/accounts/" +
      `${encodeURIComponent(gateway.accountId)}/ai/run`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${gateway.apiToken!}`,
      "cf-aig-gateway-id": gateway.gateway,
      "cf-aig-metadata": JSON.stringify(metadata),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model: modelId, input }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null || Array.isArray(body) ||
      !("success" in body) || body.success !== true || !("result" in body)) {
    throw new Error("Malformed response: REST envelope without success/result.");
  }
  return body.result;
}
