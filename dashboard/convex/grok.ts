// Minimal xAI chat call for Convex actions. The key lives only in the Convex environment.

export type GrokMessage = { role: "system" | "user" | "assistant"; content: string };

export const DEFAULT_MODEL = "grok-4.7";

export async function askGrok(
  messages: GrokMessage[],
  json?: { name: string; schema: Record<string, unknown> },
  temperature = 0.6,
): Promise<string> {
  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) throw new Error("XAI_API_KEY is not set in the Convex environment");
  const model = process.env.XAI_MODEL || DEFAULT_MODEL;
  const baseUrl = process.env.XAI_BASE_URL || "https://api.x.ai/v1";

  const body: Record<string, unknown> = { model, messages, temperature };
  if (json) body.response_format = { type: "json_schema", json_schema: { name: json.name, schema: json.schema, strict: true } };
  // Reasoning models think less with "low" – fast enough for a live chat.
  if (!/non-reasoning/.test(model)) body.reasoning_effort = "low";

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new Error(`xAI ${res.status}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("xAI returned an empty answer");
  return text;
}
