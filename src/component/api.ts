/** The one place that talks to GenMagic. */
export const BASE_URL = "https://genmagic.co/api/v1";
export const CLIENT = "convex/0.1.0";

export type Answer = {
  ok: boolean;
  status: number;
  body: Record<string, unknown>;
  error: { code: string; message: string; customerMessage?: string; payUrl?: string } | null;
};

const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);

function apiKey(): string | null {
  return process.env.GENMAGIC_API_KEY?.trim() || null;
}

/** One request. It throws only when no answer came at all. */
export async function call(
  method: "GET" | "POST",
  path: string,
  options: { body?: unknown; idempotencyKey?: string } = {},
): Promise<Answer> {
  const key = apiKey();
  if (!key) {
    return {
      ok: false,
      status: 401,
      body: {},
      error: {
        code: "missing_api_key",
        message: "GENMAGIC_API_KEY is empty. Run `npx convex env set GENMAGIC_API_KEY <your key>` and hand it to the component in convex/convex.config.ts.",
      },
    };
  }
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "X-GenMagic-Client": CLIENT,
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(options.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const parsed: unknown = await response.json().catch(() => null);
  const body = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  const said = body.error && typeof body.error === "object" ? (body.error as Record<string, unknown>) : null;
  return {
    ok: response.ok,
    status: response.status,
    body,
    error: response.ok && !said
      ? null
      : {
          code: text(said?.code) ?? `http_${response.status}`,
          message: text(said?.message) ?? `GenMagic answered ${response.status}.`,
          customerMessage: text(said?.customer_message),
          payUrl: text(said?.pay_url) ?? text(body.pay_url),
        },
  };
}

/** Whether asking the same again later can help: nothing was refused for what it says. */
export function worthAskingAgain(answer: Answer): boolean {
  return answer.status >= 500 || answer.status === 408 || answer.status === 425 || answer.status === 429 || answer.error?.code === "idempotency_in_flight";
}
