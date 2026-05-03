import { useEffect, useState } from "react";

const MODELS = [
  { id: "gpt-5.5", provider: "openai" },
  { id: "gpt-5.2", provider: "openai" },
  { id: "gpt-5-mini", provider: "openai" },
  { id: "gpt-5-nano", provider: "openai" },
  { id: "o4-mini", provider: "openai" },
  { id: "o3", provider: "openai" },
  { id: "claude-opus-4-7", provider: "anthropic", thinking: false },
  { id: "claude-opus-4-7-thinking", provider: "anthropic", thinking: true },
  { id: "claude-opus-4-6", provider: "anthropic", thinking: false },
  { id: "claude-opus-4-6-thinking", provider: "anthropic", thinking: true },
  { id: "claude-sonnet-4-6", provider: "anthropic", thinking: false },
  { id: "claude-sonnet-4-6-thinking", provider: "anthropic", thinking: true },
  { id: "claude-haiku-4-5", provider: "anthropic", thinking: false },
  { id: "openai/gpt-5.5", provider: "openrouter" },
  { id: "openai/gpt-5.5-pro", provider: "openrouter" },
  { id: "deepseek/deepseek-v4-pro", provider: "openrouter" },
  { id: "deepseek/deepseek-v4-flash", provider: "openrouter" },
  { id: "anthropic/claude-opus-4.7", provider: "openrouter" },
  { id: "gemini-3.1-pro-preview", provider: "google" },
];

function useCopy(text: string, timeout = 1500) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), timeout);
    });
  };
  return { copied, copy };
}

function CopyButton({ text, label }: { text: string; label?: string }) {
  const { copied, copy } = useCopy(text);
  return (
    <button
      onClick={copy}
      style={{
        padding: "4px 12px",
        fontSize: "12px",
        fontFamily: "inherit",
        background: copied ? "rgba(34,197,94,0.18)" : "rgba(255,255,255,0.07)",
        color: copied ? "#4ade80" : "#94a3b8",
        border: `1px solid ${copied ? "rgba(74,222,128,0.3)" : "rgba(255,255,255,0.1)"}`,
        borderRadius: "6px",
        cursor: "pointer",
        transition: "all 0.15s",
        whiteSpace: "nowrap",
      }}
    >
      {copied ? "已复制" : (label ?? "复制")}
    </button>
  );
}

function CodeRow({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
      <span style={{ color: "#64748b", fontSize: "13px", minWidth: "140px" }}>{label}</span>
      <span style={{
        flex: 1,
        fontFamily: "monospace",
        fontSize: "13px",
        color: "#e2e8f0",
        background: "rgba(0,0,0,0.25)",
        padding: "6px 12px",
        borderRadius: "6px",
        wordBreak: "break-all",
      }}>{value}</span>
      <CopyButton text={value} />
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{
      background: "rgba(255,255,255,0.04)",
      border: "1px solid rgba(255,255,255,0.08)",
      borderRadius: "12px",
      padding: "24px",
      marginBottom: "20px",
    }}>
      <h2 style={{
        fontSize: "14px",
        fontWeight: 600,
        color: "#94a3b8",
        textTransform: "uppercase",
        letterSpacing: "0.08em",
        margin: "0 0 18px",
      }}>{title}</h2>
      {children}
    </div>
  );
}

function Step({ num, text }: { num: number; text: React.ReactNode }) {
  return (
    <div style={{ display: "flex", gap: "14px", alignItems: "flex-start", marginBottom: "14px" }}>
      <div style={{
        width: "26px", height: "26px", borderRadius: "50%",
        background: "rgba(99,102,241,0.2)", border: "1px solid rgba(99,102,241,0.4)",
        color: "#818cf8", fontSize: "13px", fontWeight: 700,
        display: "flex", alignItems: "center", justifyContent: "center",
        flexShrink: 0,
      }}>{num}</div>
      <p style={{ margin: 0, color: "#cbd5e1", fontSize: "14px", lineHeight: 1.6 }}>{text}</p>
    </div>
  );
}

export default function App() {
  const [online, setOnline] = useState<boolean | null>(null);
  const baseUrl = window.location.origin;

  useEffect(() => {
    fetch(`${baseUrl}/api/healthz`)
      .then((r) => setOnline(r.ok))
      .catch(() => setOnline(false));
  }, [baseUrl]);

  const statusColor = online === null ? "#94a3b8" : online ? "#4ade80" : "#f87171";
  const statusLabel = online === null ? "检测中..." : online ? "在线" : "离线";

  return (
    <div style={{
      minHeight: "100vh",
      background: "hsl(222,47%,11%)",
      color: "#e2e8f0",
      fontFamily: "'Inter', system-ui, sans-serif",
      padding: "40px 24px",
    }}>
      <div style={{ maxWidth: "780px", margin: "0 auto" }}>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "36px", flexWrap: "wrap", gap: "12px" }}>
          <div>
            <h1 style={{ margin: 0, fontSize: "24px", fontWeight: 700, color: "#f1f5f9" }}>
              AI 代理 API
            </h1>
            <p style={{ margin: "6px 0 0", color: "#64748b", fontSize: "14px" }}>
              OpenAI 兼容反代 · 支持 OpenAI & Anthropic 模型
            </p>
          </div>
          <div style={{
            display: "flex", alignItems: "center", gap: "8px",
            background: "rgba(255,255,255,0.05)",
            border: "1px solid rgba(255,255,255,0.08)",
            padding: "8px 16px", borderRadius: "999px",
          }}>
            <div style={{
              width: "8px", height: "8px", borderRadius: "50%",
              background: statusColor,
              boxShadow: online ? `0 0 8px ${statusColor}` : "none",
            }} />
            <span style={{ fontSize: "13px", color: statusColor, fontWeight: 500 }}>{statusLabel}</span>
          </div>
        </div>

        <Section title="接入信息">
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <CodeRow label="Base URL" value={baseUrl} />
            <CodeRow label="模型列表" value={`${baseUrl}/v1/models`} />
            <CodeRow label="对话补全" value={`${baseUrl}/v1/chat/completions`} />
            <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap", marginTop: "4px" }}>
              <span style={{ color: "#64748b", fontSize: "13px", minWidth: "140px" }}>API Key</span>
              <span style={{
                fontFamily: "monospace", fontSize: "13px", color: "#94a3b8",
                background: "rgba(0,0,0,0.25)", padding: "6px 12px",
                borderRadius: "6px",
              }}>您在 Secrets 中设置的 <strong style={{ color: "#e2e8f0" }}>PROXY_API_KEY</strong> 值</span>
            </div>
          </div>
        </Section>

        <Section title="CherryStudio 配置指南 · 4 步完成">
          <Step num={1} text={<>在 CherryStudio 设置中找到 <strong>服务商 → 添加服务商</strong>，服务商类型选择 <strong>OpenAI</strong></>} />
          <Step num={2} text={<>将上方 <strong>Base URL</strong>（即您的发布域名）填入 API 地址字段，末尾无需加 <code style={{ background: "rgba(0,0,0,0.3)", padding: "2px 6px", borderRadius: "4px", fontSize: "12px" }}>/v1</code>，CherryStudio 会自动拼接</>} />
          <Step num={3} text={<>API Key 填写您在 Replit Secrets 中设置的 <strong>PROXY_API_KEY</strong> 的值</>} />
          <Step num={4} text={<>点击 <strong>检查</strong> 验证连接，然后在下方模型列表中选择您要使用的模型即可开始对话</>} />
        </Section>

        <Section title="可用模型">
          <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
            {MODELS.map((m) => (
              <div
                key={m.id}
                style={{
                  display: "flex", alignItems: "center", gap: "8px",
                  background: "rgba(0,0,0,0.2)",
                  border: `1px solid ${"thinking" in m && m.thinking ? "rgba(168,85,247,0.35)" : m.provider === "openai" ? "rgba(59,130,246,0.25)" : "rgba(249,115,22,0.25)"}`,
                  borderRadius: "8px",
                  padding: "8px 12px",
                }}
              >
                <span style={{
                  fontSize: "11px", fontWeight: 600,
                  padding: "2px 7px", borderRadius: "4px",
                  background: m.provider === "openai" ? "rgba(59,130,246,0.2)" : "rgba(249,115,22,0.2)",
                  color: m.provider === "openai" ? "#60a5fa" : "#fb923c",
                }}>
                  {m.provider === "openai" ? "OpenAI" : "Anthropic"}
                </span>
                {"thinking" in m && m.thinking && (
                  <span style={{
                    fontSize: "11px", fontWeight: 600,
                    padding: "2px 7px", borderRadius: "4px",
                    background: "rgba(168,85,247,0.2)",
                    color: "#c084fc",
                  }}>思考</span>
                )}
                <span style={{ fontFamily: "monospace", fontSize: "13px", color: "#e2e8f0" }}>{m.id}</span>
                <CopyButton text={m.id} label="复制 ID" />
              </div>
            ))}
          </div>
        </Section>

        <Section title="API 端点说明">
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {[
              { method: "GET", path: "/v1/models", desc: "返回所有可用模型列表（OpenAI 兼容格式）" },
              { method: "POST", path: "/v1/chat/completions", desc: "对话补全，支持 stream=true 流式输出，gpt/o 前缀路由至 OpenAI，claude 前缀路由至 Anthropic" },
            ].map((ep) => (
              <div key={ep.path} style={{ display: "flex", gap: "12px", alignItems: "flex-start" }}>
                <span style={{
                  fontSize: "11px", fontWeight: 700,
                  padding: "3px 8px", borderRadius: "4px",
                  background: ep.method === "GET" ? "rgba(34,197,94,0.15)" : "rgba(99,102,241,0.15)",
                  color: ep.method === "GET" ? "#4ade80" : "#a5b4fc",
                  flexShrink: 0,
                }}>{ep.method}</span>
                <div>
                  <code style={{ fontSize: "13px", color: "#e2e8f0" }}>{ep.path}</code>
                  <p style={{ margin: "4px 0 0", fontSize: "13px", color: "#64748b" }}>{ep.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </Section>

        <div style={{ textAlign: "center", color: "#334155", fontSize: "12px", marginTop: "32px" }}>
          使用 Replit AI Integrations · 无需自备 API Key · 按 Replit 信用额度计费
        </div>
      </div>
    </div>
  );
}
