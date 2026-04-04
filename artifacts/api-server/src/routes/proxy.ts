import { Router } from "express";
import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";

const router = Router();

const openai = new OpenAI({
  baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
  apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY ?? "dummy",
});

const anthropic = new Anthropic({
  baseURL: process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL,
  apiKey: process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY ?? "dummy",
});

const MODELS = [
  { id: "gpt-5.2", object: "model", owned_by: "openai" },
  { id: "gpt-5-mini", object: "model", owned_by: "openai" },
  { id: "gpt-5-nano", object: "model", owned_by: "openai" },
  { id: "o4-mini", object: "model", owned_by: "openai" },
  { id: "o3", object: "model", owned_by: "openai" },
  { id: "claude-opus-4-6", object: "model", owned_by: "anthropic" },
  { id: "claude-sonnet-4-6", object: "model", owned_by: "anthropic" },
  { id: "claude-haiku-4-5", object: "model", owned_by: "anthropic" },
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

router.get("/models", (req, res) => {
  res.json({ object: "list", data: MODELS });
});

router.post("/chat/completions", async (req, res) => {
  if (!checkAuth(req, res)) return;

  const { model = "gpt-5.2", messages = [], stream = false, ...rest } = req.body as {
    model?: string;
    messages?: Array<{ role: string; content: string }>;
    stream?: boolean;
    [key: string]: unknown;
  };

  const isAnthropic = model.startsWith("claude");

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
        if (typeof (res as unknown as { flush?: () => void }).flush === "function") {
          (res as unknown as { flush: () => void }).flush();
        }
      }, 5000);

      req.on("close", () => {
        if (keepAliveInterval) clearInterval(keepAliveInterval);
      });
    }

    if (isAnthropic) {
      const systemMessages = (messages as Array<{ role: string; content: string }>)
        .filter((m) => m.role === "system")
        .map((m) => m.content)
        .join("\n");
      const chatMessages = (messages as Array<{ role: string; content: string }>).filter(
        (m) => m.role === "user" || m.role === "assistant"
      ) as Anthropic.MessageParam[];

      if (stream) {
        const anthropicStream = anthropic.messages.stream({
          model,
          max_tokens: 8192,
          ...(systemMessages ? { system: systemMessages } : {}),
          messages: chatMessages,
        });

        const chunkId = `chatcmpl-${Date.now()}`;
        const created = Math.floor(Date.now() / 1000);

        for await (const event of anthropicStream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            const chunk = {
              id: chunkId,
              object: "chat.completion.chunk",
              created,
              model,
              choices: [{ index: 0, delta: { content: event.delta.text }, finish_reason: null }],
            };
            res.write(`data: ${JSON.stringify(chunk)}\n\n`);
            if (typeof (res as unknown as { flush?: () => void }).flush === "function") {
              (res as unknown as { flush: () => void }).flush();
            }
          } else if (event.type === "message_stop") {
            const finalChunk = {
              id: chunkId,
              object: "chat.completion.chunk",
              created,
              model,
              choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            };
            res.write(`data: ${JSON.stringify(finalChunk)}\n\n`);
            res.write("data: [DONE]\n\n");
          }
        }
        res.end();
      } else {
        const response = await anthropic.messages.create({
          model,
          max_tokens: 8192,
          ...(systemMessages ? { system: systemMessages } : {}),
          messages: chatMessages,
        });

        const textContent = response.content.find((c) => c.type === "text");
        const text = textContent && textContent.type === "text" ? textContent.text : "";

        res.json({
          id: `chatcmpl-${Date.now()}`,
          object: "chat.completion",
          created: Math.floor(Date.now() / 1000),
          model,
          choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }],
          usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
        });
      }
    } else {
      if (stream) {
        const openaiStream = await openai.chat.completions.create({
          model,
          messages: messages as OpenAI.ChatCompletionMessageParam[],
          stream: true,
          ...rest,
        } as OpenAI.ChatCompletionCreateParamsStreaming);

        for await (const chunk of openaiStream) {
          res.write(`data: ${JSON.stringify(chunk)}\n\n`);
          if (typeof (res as unknown as { flush?: () => void }).flush === "function") {
            (res as unknown as { flush: () => void }).flush();
          }
        }
        res.write("data: [DONE]\n\n");
        res.end();
      } else {
        const response = await openai.chat.completions.create({
          model,
          messages: messages as OpenAI.ChatCompletionMessageParam[],
          stream: false,
          ...rest,
        } as OpenAI.ChatCompletionCreateParamsNonStreaming);
        res.json(response);
      }
    }
  } catch (err: unknown) {
    const error = err as { status?: number; message?: string; error?: unknown };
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
