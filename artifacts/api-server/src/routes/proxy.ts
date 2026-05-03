import { Router } from "express";
import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";

const router = Router();

// Replit AI Integrations proxy runs on a fixed local port inside every Repl
// container. The "API key" values are public dummy placeholders — real auth
// happens through the Replit account context at the localhost proxy. So it's
// safe to hardcode these as defaults; remixers won't have to re-fill secrets.
// Env vars still take precedence if Replit ever changes the layout.
const MODELFARM_BASE = "http://localhost:1106/modelfarm";
const MODELFARM_DUMMY_KEY = "_DUMMY_API_KEY_";

const openai = new OpenAI({
  baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL ?? `${MODELFARM_BASE}/openai`,
  apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY ?? MODELFARM_DUMMY_KEY,
  timeout: 30 * 60 * 1000,
});

const anthropic = new Anthropic({
  baseURL: process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL ?? `${MODELFARM_BASE}/anthropic`,
  apiKey: process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY ?? MODELFARM_DUMMY_KEY,
  timeout: 30 * 60 * 1000,
});

const openrouter = new OpenAI({
  baseURL: process.env.AI_INTEGRATIONS_OPENROUTER_BASE_URL ?? `${MODELFARM_BASE}/openrouter`,
  apiKey: process.env.AI_INTEGRATIONS_OPENROUTER_API_KEY ?? MODELFARM_DUMMY_KEY,
  timeout: 30 * 60 * 1000,
});

const GEMINI_BASE_URL = process.env.AI_INTEGRATIONS_GEMINI_BASE_URL ?? `${MODELFARM_BASE}/gemini`;
const GEMINI_API_KEY = process.env.AI_INTEGRATIONS_GEMINI_API_KEY ?? MODELFARM_DUMMY_KEY;

// Models routed through OpenRouter (slash format: <provider>/<model>).
// These get the `reasoning` field forwarded so CherryStudio/Kelivo can render CoT.
const OPENROUTER_MODELS = new Set([
  "openai/gpt-5.5",
  "openai/gpt-5.5-pro",
  "deepseek/deepseek-v4-pro",
  "deepseek/deepseek-v4-flash",
  "anthropic/claude-opus-4.7",
]);

// Models routed through the native Gemini API (different request/response shape).
const GEMINI_MODELS = new Set([
  "gemini-3.1-pro-preview",
]);

// Models with "-thinking" suffix always have extended thinking enabled,
// regardless of whether the client sends a thinking parameter.
// The real Anthropic model name is the part before "-thinking".
const THINKING_SUFFIX = "-thinking";

const MODELS = [
  { id: "gpt-5.5", object: "model", owned_by: "openai" },
  { id: "gpt-5.2", object: "model", owned_by: "openai" },
  { id: "gpt-5-mini", object: "model", owned_by: "openai" },
  { id: "gpt-5-nano", object: "model", owned_by: "openai" },
  { id: "o4-mini", object: "model", owned_by: "openai" },
  { id: "o3", object: "model", owned_by: "openai" },
  { id: "claude-opus-4-7", object: "model", owned_by: "anthropic" },
  { id: "claude-opus-4-7-thinking", object: "model", owned_by: "anthropic" },
  { id: "claude-opus-4-6", object: "model", owned_by: "anthropic" },
  { id: "claude-opus-4-6-thinking", object: "model", owned_by: "anthropic" },
  { id: "claude-sonnet-4-6", object: "model", owned_by: "anthropic" },
  { id: "claude-sonnet-4-6-thinking", object: "model", owned_by: "anthropic" },
  { id: "claude-haiku-4-5", object: "model", owned_by: "anthropic" },
  { id: "openai/gpt-5.5", object: "model", owned_by: "openrouter" },
  { id: "openai/gpt-5.5-pro", object: "model", owned_by: "openrouter" },
  { id: "deepseek/deepseek-v4-pro", object: "model", owned_by: "openrouter" },
  { id: "deepseek/deepseek-v4-flash", object: "model", owned_by: "openrouter" },
  { id: "anthropic/claude-opus-4.7", object: "model", owned_by: "openrouter" },
  { id: "gemini-3.1-pro-preview", object: "model", owned_by: "google" },
];

function checkAuth(req: Router.Request, res: Router.Response): boolean {
  const proxyKey = process.env.PROXY_API_KEY;
  const authHeader = req.headers["authorization"] ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!proxyKey || token !== proxyKey) {
    res.status(401).json({
      error: { message: "Invalid or missing API key", type: "invalid_request_error", code: "invalid_api_key" },
    });
    return false;
  }
  return true;
}

function flushRes(res: Router.Response) {
  if (typeof (res as unknown as { flush?: () => void }).flush === "function") {
    (res as unknown as { flush: () => void }).flush();
  }
}

router.get("/models", (req, res) => {
  res.json({ object: "list", data: MODELS });
});

router.post("/chat/completions", async (req, res) => {
  if (!checkAuth(req, res)) return;

  // Log full request keys + params (excluding message content) for debugging
  const bodyPreview = { ...req.body };
  const rawMessages = req.body.messages as Array<{ role: string; content: unknown }> | undefined;
  if (rawMessages) {
    bodyPreview.messages = rawMessages.map((m) => ({
      role: m.role,
      contentType: Array.isArray(m.content)
        ? `array[${(m.content as unknown[]).length}]: ${(m.content as Array<{ type: string }>).map((p) => p.type).join(",")}`
        : typeof m.content,
      contentLength: typeof m.content === "string" ? m.content.length : undefined,
    }));
  }
  req.log.info({ bodyPreview }, "proxy /v1/chat/completions request");

  type OAIContentPart =
    | { type: "text"; text: string }
    | { type: "image_url"; image_url: { url: string; detail?: string } };

  type OAIMessage = { role: string; content: string | OAIContentPart[] };

  const {
    model: rawModel = "gpt-5.2",
    messages = [],
    stream = false,
    thinking,
    max_tokens,
    ...rest
  } = req.body as {
    model?: string;
    messages?: OAIMessage[];
    stream?: boolean;
    thinking?: { type: "enabled"; budget_tokens?: number };
    max_tokens?: number;
    [key: string]: unknown;
  };

  // Detect actual image media type from base64 data magic bytes,
  // ignoring whatever MIME type the client declared (they often mismatch).
  function detectMediaType(base64Data: string): "image/jpeg" | "image/png" | "image/gif" | "image/webp" {
    const prefix = base64Data.slice(0, 12);
    if (prefix.startsWith("/9j/")) return "image/jpeg";
    if (prefix.startsWith("iVBOR")) return "image/png";
    if (prefix.startsWith("R0lGOD")) return "image/gif";
    if (prefix.startsWith("UklGR")) return "image/webp";
    // Fallback: decode first 4 bytes and check magic numbers
    try {
      const bytes = Buffer.from(base64Data.slice(0, 16), "base64");
      if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
      if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
      if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "image/gif";
      if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return "image/webp";
    } catch { /* ignore */ }
    return "image/jpeg"; // safe default
  }

  // Convert an OpenAI content part array to Anthropic content blocks.
  function toAnthropicContent(content: string | OAIContentPart[]): Anthropic.ContentBlockParam[] {
    if (typeof content === "string") {
      return [{ type: "text", text: content }];
    }
    return content.map((part): Anthropic.ContentBlockParam => {
      if (part.type === "text") {
        return { type: "text", text: part.text };
      }
      // image_url -> Anthropic image block
      const url = part.image_url.url;
      if (url.startsWith("data:")) {
        // data:<media_type>;base64,<data>
        const commaIdx = url.indexOf(",");
        const data = url.slice(commaIdx + 1);
        // Auto-detect the real media type from image magic bytes
        const mediaType = detectMediaType(data);
        return {
          type: "image",
          source: { type: "base64", media_type: mediaType, data },
        };
      }
      // Regular URL
      return {
        type: "image",
        source: { type: "url", url },
      };
    });
  }

  // Detect "-thinking" suffix models — strip suffix, force thinking on
  const forceThinking = rawModel.endsWith(THINKING_SUFFIX);
  const model = forceThinking ? rawModel.slice(0, -THINKING_SUFFIX.length) : rawModel;

  const isOpenRouter = OPENROUTER_MODELS.has(model);
  const isGemini = GEMINI_MODELS.has(model);
  const isAnthropic = model.startsWith("claude") && !isOpenRouter;

  // Claude 4.7+ uses a new thinking API: thinking.type="adaptive" plus
  // output_config.effort instead of the old enabled+budget_tokens form.
  const useAdaptiveThinking = /claude-(?:opus|sonnet|haiku)-4-(?:[7-9]|\d{2,})/.test(model);

  // Build Anthropic thinking config:
  // 1. Force-on for -thinking suffix models
  // 2. Forward client-supplied thinking param
  // 3. Off otherwise
  const resolvedMaxTokens = max_tokens ?? 32000;
  let thinkingConfig: Anthropic.ThinkingConfigParam | undefined;
  let outputConfig: { effort: "low" | "medium" | "high" | "xhigh" | "max" } | undefined;
  if (forceThinking) {
    if (useAdaptiveThinking) {
      thinkingConfig = { type: "adaptive" } as Anthropic.ThinkingConfigParam;
      outputConfig = { effort: "max" };
    } else {
      thinkingConfig = { type: "enabled", budget_tokens: Math.min(10000, resolvedMaxTokens - 1) };
    }
  } else if (thinking?.type === "enabled") {
    if (useAdaptiveThinking) {
      thinkingConfig = { type: "adaptive" } as Anthropic.ThinkingConfigParam;
      outputConfig = { effort: "high" };
    } else {
      thinkingConfig = {
        type: "enabled",
        budget_tokens: Math.max(1024, Math.min(thinking.budget_tokens ?? 10000, resolvedMaxTokens - 1)),
      };
    }
  }

  let keepAliveInterval: ReturnType<typeof setInterval> | null = null;

  try {
    if (stream) {
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();

      keepAliveInterval = setInterval(() => {
        res.write(": keepalive\n\n");
        flushRes(res);
      }, 5000);

      req.on("close", () => {
        if (keepAliveInterval) clearInterval(keepAliveInterval);
      });
    }

    if (isAnthropic) {
      const systemMessages = messages
        .filter((m) => m.role === "system")
        .map((m) => (typeof m.content === "string" ? m.content : m.content.map((p) => (p.type === "text" ? p.text : "")).join("")))
        .join("\n");
      const chatMessages: Anthropic.MessageParam[] = messages
        .filter((m) => m.role === "user" || m.role === "assistant")
        .map((m) => ({
          role: m.role as "user" | "assistant",
          content: toAnthropicContent(m.content),
        }));

      // Log what we're actually sending to Anthropic
      req.log.info({
        anthropicModel: model,
        thinking: !!thinkingConfig,
        messageContentTypes: chatMessages.map((m) => ({
          role: m.role,
          contentBlocks: Array.isArray(m.content)
            ? (m.content as Array<{ type: string }>).map((b) => b.type)
            : typeof m.content,
        })),
      }, "sending to Anthropic");

      // Whitelist Anthropic-native fields. We can NOT do `...rest` here
      // because OpenAI clients (CherryStudio/Kelivo) routinely send
      // OpenAI-only fields like stream_options, frequency_penalty,
      // response_format, etc. that Anthropic rejects with a 400.
      const r = rest as Record<string, unknown>;
      const anthropicAllowed: Record<string, unknown> = {};
      for (const k of [
        "temperature", "top_p", "top_k", "stop_sequences",
        "tools", "tool_choice", "metadata", "service_tier", "betas",
      ]) {
        if (r[k] !== undefined) anthropicAllowed[k] = r[k];
      }
      // Claude 4.7+ deprecates `temperature` entirely; older Claude models
      // with thinking enabled require temperature=1 (and reject top_p too).
      // Strip both silently in those cases so OpenAI clients with default
      // sliders just work instead of getting upstream 400s.
      if (useAdaptiveThinking || thinkingConfig) {
        delete anthropicAllowed.temperature;
        delete anthropicAllowed.top_p;
      }
      // All Claude models reject having `temperature` AND `top_p` set at the
      // same time. OpenAI clients send both by default — drop top_p and keep
      // temperature (the more commonly tuned knob).
      if (anthropicAllowed.temperature !== undefined && anthropicAllowed.top_p !== undefined) {
        delete anthropicAllowed.top_p;
      }
      const anthropicParams: Anthropic.MessageCreateParamsNonStreaming = {
        ...anthropicAllowed,
        model,
        max_tokens: resolvedMaxTokens,
        ...(systemMessages ? { system: systemMessages } : {}),
        ...(thinkingConfig ? { thinking: thinkingConfig } : {}),
        ...(outputConfig ? { output_config: outputConfig } : {}),
        messages: chatMessages,
      } as Anthropic.MessageCreateParamsNonStreaming;

      if (stream) {
        const anthropicStream = anthropic.messages.stream(
          anthropicParams as Anthropic.MessageStreamParams
        );

        const chunkId = `chatcmpl-${Date.now()}`;
        const created = Math.floor(Date.now() / 1000);
        let firstTextLogged = false;

        for await (const event of anthropicStream) {
          if (event.type === "content_block_delta") {
            if (event.delta.type === "text_delta") {
              if (!firstTextLogged) {
                req.log.info({ firstText: event.delta.text.slice(0, 200) }, "Anthropic first text chunk");
                firstTextLogged = true;
              }
              const chunk = {
                id: chunkId,
                object: "chat.completion.chunk",
                created,
                model: rawModel,
                choices: [{
                  index: 0,
                  delta: { content: event.delta.text },
                  finish_reason: null,
                }],
              };
              res.write(`data: ${JSON.stringify(chunk)}\n\n`);
              flushRes(res);
            } else if (event.delta.type === "thinking_delta") {
              // reasoning_content is recognized by CherryStudio / Kelivo
              const chunk = {
                id: chunkId,
                object: "chat.completion.chunk",
                created,
                model: rawModel,
                choices: [{
                  index: 0,
                  delta: { reasoning_content: event.delta.thinking },
                  finish_reason: null,
                }],
              };
              res.write(`data: ${JSON.stringify(chunk)}\n\n`);
              flushRes(res);
            }
          } else if (event.type === "message_stop") {
            const finalChunk = {
              id: chunkId,
              object: "chat.completion.chunk",
              created,
              model: rawModel,
              choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            };
            res.write(`data: ${JSON.stringify(finalChunk)}\n\n`);
            res.write("data: [DONE]\n\n");
          }
        }
        res.end();
      } else {
        const response = await anthropic.messages.create(anthropicParams);

        let thinkingText = "";
        let answerText = "";
        for (const block of response.content) {
          if (block.type === "thinking") thinkingText += block.thinking;
          else if (block.type === "text") answerText += block.text;
        }

        res.json({
          id: `chatcmpl-${Date.now()}`,
          object: "chat.completion",
          created: Math.floor(Date.now() / 1000),
          model: rawModel,
          choices: [{
            index: 0,
            message: {
              role: "assistant",
              content: answerText,
              ...(thinkingText ? { reasoning_content: thinkingText } : {}),
            },
            finish_reason: "stop",
          }],
          usage: {
            prompt_tokens: response.usage?.input_tokens ?? 0,
            completion_tokens: response.usage?.output_tokens ?? 0,
            total_tokens: (response.usage?.input_tokens ?? 0) + (response.usage?.output_tokens ?? 0),
          },
        });
      }
    } else if (isGemini) {
      // Native Gemini API: convert OpenAI request -> Gemini, stream back as
      // OpenAI-format SSE chunks. Forwards `thought:true` parts as
      // reasoning_content for CherryStudio / Kelivo CoT display.
      type GeminiPart =
        | { text: string; thought?: boolean }
        | { inlineData: { mimeType: string; data: string } }
        | { fileData: { mimeType?: string; fileUri: string } };
      type GeminiContent = { role: "user" | "model"; parts: GeminiPart[] };

      function toGeminiParts(content: string | OAIContentPart[]): GeminiPart[] {
        if (typeof content === "string") return [{ text: content }];
        return content.map((p): GeminiPart => {
          if (p.type === "text") return { text: p.text };
          const url = p.image_url.url;
          if (url.startsWith("data:")) {
            const commaIdx = url.indexOf(",");
            const data = url.slice(commaIdx + 1);
            const mimeType = detectMediaType(data);
            return { inlineData: { mimeType, data } };
          }
          return { fileData: { fileUri: url } };
        });
      }

      const systemText = messages
        .filter((m) => m.role === "system")
        .map((m) => (typeof m.content === "string" ? m.content : m.content.map((p) => (p.type === "text" ? p.text : "")).join("")))
        .join("\n");
      const contents: GeminiContent[] = messages
        .filter((m) => m.role === "user" || m.role === "assistant")
        .map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: toGeminiParts(m.content),
        }));

      // Map common OpenAI sampling fields into Gemini's generationConfig.
      // Anything the client puts in `generationConfig` overrides our mapping.
      const r = rest as Record<string, unknown>;
      const baseGenCfg: Record<string, unknown> = {};
      if (typeof r.temperature === "number") baseGenCfg.temperature = r.temperature;
      if (typeof r.top_p === "number") baseGenCfg.topP = r.top_p;
      if (typeof r.top_k === "number") baseGenCfg.topK = r.top_k;
      if (typeof r.frequency_penalty === "number") baseGenCfg.frequencyPenalty = r.frequency_penalty;
      if (typeof r.presence_penalty === "number") baseGenCfg.presencePenalty = r.presence_penalty;
      if (typeof r.seed === "number") baseGenCfg.seed = r.seed;
      if (max_tokens !== undefined) baseGenCfg.maxOutputTokens = max_tokens;
      if (Array.isArray(r.stop)) baseGenCfg.stopSequences = r.stop;
      else if (typeof r.stop === "string") baseGenCfg.stopSequences = [r.stop];
      const userGenCfg = (r.generationConfig as Record<string, unknown> | undefined) ?? {};
      const generationConfig = { ...baseGenCfg, ...userGenCfg };

      const body: Record<string, unknown> = { contents };
      if (Object.keys(generationConfig).length > 0) body.generationConfig = generationConfig;
      if (systemText) body.systemInstruction = { parts: [{ text: systemText }] };
      // Pass through Gemini-native fields if client supplied them.
      for (const k of ["safetySettings", "tools", "toolConfig", "cachedContent", "labels", "routingConfig"] as const) {
        if (r[k] !== undefined) body[k] = r[k];
      }

      const action = stream ? "streamGenerateContent?alt=sse" : "generateContent";
      const url = `${GEMINI_BASE_URL}/models/${model}:${action}`;
      const upstream = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": GEMINI_API_KEY,
        },
        body: JSON.stringify(body),
      });

      if (!upstream.ok || !upstream.body) {
        const errText = await upstream.text().catch(() => "");
        throw Object.assign(new Error(`Gemini upstream ${upstream.status}: ${errText.slice(0, 500)}`), { status: upstream.status });
      }

      const chunkId = `chatcmpl-${Date.now()}`;
      const created = Math.floor(Date.now() / 1000);

      type GeminiResp = {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string; thought?: boolean }> };
          finishReason?: string;
        }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
      };

      function emitFromCandidate(payload: GeminiResp, finalize: boolean) {
        const cand = payload.candidates?.[0];
        const parts = cand?.content?.parts ?? [];
        for (const part of parts) {
          if (typeof part.text !== "string" || part.text.length === 0) continue;
          const delta: Record<string, unknown> = part.thought
            ? { reasoning_content: part.text }
            : { content: part.text };
          const chunk = {
            id: chunkId,
            object: "chat.completion.chunk",
            created,
            model: rawModel,
            choices: [{ index: 0, delta, finish_reason: null }],
          };
          res.write(`data: ${JSON.stringify(chunk)}\n\n`);
          flushRes(res);
        }
        if (finalize) {
          const finishReason = cand?.finishReason === "STOP" || !cand?.finishReason ? "stop" : cand.finishReason.toLowerCase();
          const finalChunk = {
            id: chunkId,
            object: "chat.completion.chunk",
            created,
            model: rawModel,
            choices: [{ index: 0, delta: {}, finish_reason: finishReason }],
          };
          res.write(`data: ${JSON.stringify(finalChunk)}\n\n`);
          res.write("data: [DONE]\n\n");
        }
      }

      if (stream) {
        const reader = upstream.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        // Parse SSE: lines beginning with "data: " followed by blank line.
        // eslint-disable-next-line no-constant-condition
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = buf.indexOf("\n")) !== -1) {
            const line = buf.slice(0, idx).trimEnd();
            buf = buf.slice(idx + 1);
            if (!line.startsWith("data:")) continue;
            const payloadStr = line.slice(5).trim();
            if (!payloadStr) continue;
            try {
              const payload = JSON.parse(payloadStr) as GeminiResp;
              emitFromCandidate(payload, false);
            } catch (e) {
              req.log.warn({ err: String(e), line: payloadStr.slice(0, 200) }, "gemini SSE parse failed");
            }
          }
        }
        // Final chunk with finish_reason.
        const finalChunk = {
          id: chunkId,
          object: "chat.completion.chunk",
          created,
          model: rawModel,
          choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
        };
        res.write(`data: ${JSON.stringify(finalChunk)}\n\n`);
        res.write("data: [DONE]\n\n");
        res.end();
      } else {
        const payload = (await upstream.json()) as GeminiResp;
        const cand = payload.candidates?.[0];
        const parts = cand?.content?.parts ?? [];
        let answerText = "";
        let thinkingText = "";
        for (const p of parts) {
          if (typeof p.text !== "string") continue;
          if (p.thought) thinkingText += p.text;
          else answerText += p.text;
        }
        const usage = payload.usageMetadata;
        res.json({
          id: chunkId,
          object: "chat.completion",
          created,
          model: rawModel,
          choices: [{
            index: 0,
            message: {
              role: "assistant",
              content: answerText,
              ...(thinkingText ? { reasoning_content: thinkingText } : {}),
            },
            finish_reason: cand?.finishReason === "STOP" || !cand?.finishReason ? "stop" : cand.finishReason.toLowerCase(),
          }],
          usage: {
            prompt_tokens: usage?.promptTokenCount ?? 0,
            completion_tokens: usage?.candidatesTokenCount ?? 0,
            total_tokens: usage?.totalTokenCount ?? 0,
          },
        });
      }
    } else if (isOpenRouter) {
      // OpenRouter: forward via OpenAI-compatible client and remap the
      // `reasoning` field so reasoning_content shows as a chain-of-thought
      // in CherryStudio / Kelivo. Ask the upstream for a medium reasoning
      // effort by default; clients may override with their own `reasoning`.
      const reasoningParam = (rest as { reasoning?: unknown }).reasoning ?? { effort: "medium" };
      const restWithoutReasoning = { ...rest } as Record<string, unknown>;
      delete restWithoutReasoning.reasoning;

      const orParams = {
        model,
        messages: messages as OpenAI.ChatCompletionMessageParam[],
        ...(max_tokens !== undefined ? { max_tokens } : {}),
        reasoning: reasoningParam,
        ...restWithoutReasoning,
      };

      if (stream) {
        const orStream = await openrouter.chat.completions.create({
          ...orParams,
          stream: true,
        } as unknown as OpenAI.ChatCompletionCreateParamsStreaming);

        for await (const chunk of orStream) {
          // Copy delta.reasoning -> delta.reasoning_content for downstream UIs.
          const choices = (chunk as { choices?: Array<{ delta?: Record<string, unknown> }> }).choices;
          if (choices) {
            for (const c of choices) {
              const reasoning = c.delta?.reasoning;
              if (typeof reasoning === "string" && reasoning.length > 0 && c.delta) {
                c.delta.reasoning_content = reasoning;
              }
            }
          }
          res.write(`data: ${JSON.stringify(chunk)}\n\n`);
          flushRes(res);
        }
        res.write("data: [DONE]\n\n");
        res.end();
      } else {
        const response = await openrouter.chat.completions.create({
          ...orParams,
          stream: false,
        } as unknown as OpenAI.ChatCompletionCreateParamsNonStreaming);
        // Mirror message.reasoning -> message.reasoning_content in non-stream too.
        const choices = (response as { choices?: Array<{ message?: Record<string, unknown> }> }).choices;
        if (choices) {
          for (const c of choices) {
            const reasoning = c.message?.reasoning;
            if (typeof reasoning === "string" && reasoning.length > 0 && c.message) {
              c.message.reasoning_content = reasoning;
            }
          }
        }
        res.json(response);
      }
    } else {
      // OpenAI reasoning models (gpt-5*, o-series) reject any non-default
      // sampling params: temperature/top_p/frequency_penalty/presence_penalty
      // must be omitted or =default, otherwise the upstream returns 400.
      // Strip them silently so OpenAI clients with default sliders just work.
      const isReasoningModel = /^(?:gpt-5|o\d)/.test(model);
      const oaiRest = { ...rest } as Record<string, unknown>;
      if (isReasoningModel) {
        delete oaiRest.temperature;
        delete oaiRest.top_p;
        delete oaiRest.frequency_penalty;
        delete oaiRest.presence_penalty;
      }

      if (stream) {
        const openaiStream = await openai.chat.completions.create({
          model,
          messages: messages as OpenAI.ChatCompletionMessageParam[],
          stream: true,
          ...(max_tokens !== undefined ? { max_completion_tokens: max_tokens } : {}),
          ...oaiRest,
        } as OpenAI.ChatCompletionCreateParamsStreaming);

        for await (const chunk of openaiStream) {
          res.write(`data: ${JSON.stringify(chunk)}\n\n`);
          flushRes(res);
        }
        res.write("data: [DONE]\n\n");
        res.end();
      } else {
        const response = await openai.chat.completions.create({
          model,
          messages: messages as OpenAI.ChatCompletionMessageParam[],
          stream: false,
          ...(max_tokens !== undefined ? { max_completion_tokens: max_tokens } : {}),
          ...oaiRest,
        } as OpenAI.ChatCompletionCreateParamsNonStreaming);
        res.json(response);
      }
    }
  } catch (err: unknown) {
    const error = err as { status?: number; message?: string; error?: unknown };
    req.log.error({ status: error.status, message: error.message, error: error.error }, "proxy error");
    if (stream && !res.headersSent) {
      res.setHeader("Content-Type", "text/event-stream");
      res.flushHeaders();
    }
    if (stream) {
      res.write(`data: ${JSON.stringify({ error: { message: error.message ?? "Unknown error", type: "api_error" } })}\n\n`);
      res.end();
    } else if (!res.headersSent) {
      res.status(error.status ?? 500).json({
        error: { message: error.message ?? "Unknown error", type: "api_error" },
      });
    }
  } finally {
    if (keepAliveInterval) clearInterval(keepAliveInterval);
  }
});

export default router;
