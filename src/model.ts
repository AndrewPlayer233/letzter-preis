export interface TextModel {
  complete(system: string, user: string): Promise<string>;
}

export const DEV_MODEL = "grok-4.20-0309-non-reasoning";
export const DEMO_MODEL = "grok-4.7";

export function resolveModelName(env: NodeJS.ProcessEnv): string {
  const chosen = env.XAI_MODEL?.trim();
  return chosen ? chosen : DEV_MODEL;
}

export function scriptedModel(replies: string[]): TextModel & { prompts: string[] } {
  const prompts: string[] = [];
  let index = 0;
  return {
    prompts,
    async complete(system: string, user: string) {
      prompts.push(`${system}\n${user}`);
      const reply = replies[Math.min(index, replies.length - 1)] ?? "";
      index += 1;
      return reply;
    },
  };
}

/** Writes the German message the brief already decided. Used by tests, never the network. */
export function cooperativeBuyerModel(): TextModel & { prompts: string[] } {
  const prompts: string[] = [];
  return {
    prompts,
    async complete(system: string, user: string) {
      prompts.push(`${system}\n${user}`);
      const brief = JSON.parse(user) as {
        kind: string;
        offerEuros: number | null;
        discloseAssistant: boolean;
        question: string | null;
      };
      if (brief.kind === "offer") {
        return `Hallo, ich bin ein KI-Assistent und schreibe für einen Interessenten. Danke fürs Inserat. Ich biete ${brief.offerEuros} €, Zahlung bei Übergabe oder über PayLivery.`;
      }
      if (brief.kind === "accept") {
        const lead = brief.discloseAssistant ? "Hallo, ich bin ein KI-Assistent. " : "Danke dir 🙂 ";
        return `${lead}Ich nehme ${brief.offerEuros} € an, Zahlung bei Übergabe oder über PayLivery.`;
      }
      if (brief.kind === "ask") {
        const lead = brief.discloseAssistant ? "Hallo, ich bin ein KI-Assistent. " : "";
        return `${lead}${brief.question}`;
      }
      if (brief.discloseAssistant) return "Hallo, ich bin ein KI-Assistent. Danke dir, ich steige aus.";
      return "Danke für die Nachricht. Das passt für mich nicht, ich steige aus.";
    },
  };
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export function createXaiModel(options: {
  apiKey: string;
  model: string;
  fetchImpl?: FetchLike;
}): TextModel {
  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
  return {
    async complete(system: string, user: string) {
      const response = await fetchImpl("https://api.x.ai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: options.model,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) {
        throw new Error(`xAI request failed with status ${response.status}`);
      }
      const body = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const content = body.choices?.[0]?.message?.content;
      if (!content) throw new Error("xAI response had no message");
      return content;
    },
  };
}
