import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { PRICES, type Effort } from "../config.js";

export type LlmImage =
  | { type: "url"; url: string }
  | { type: "base64"; mediaType: "image/jpeg" | "image/png" | "image/webp"; data: string };

export interface LlmRequest<T> {
  schema: z.ZodType<T>;
  /** Stable instructions and context; cached across calls in a batch. */
  system: string;
  prompt: string;
  images?: LlmImage[];
  effort?: Effort;
  maxTokens?: number;
}

export interface LlmResult<T> {
  data: T;
  costUsd: number;
  model: string;
}

/** Everything that talks to a model goes through this, so tests can fake it. */
export interface LlmClient {
  generate<T>(req: LlmRequest<T>): Promise<LlmResult<T>>;
}

export class LlmRefusalError extends Error {}

interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

export function costOfUsage(model: string, usage: Usage): number {
  const p = PRICES.claude[model] ?? PRICES.claude["claude-opus-5-5"]!;
  const perToken = (usdPerMillion: number) => usdPerMillion / 1_000_000;
  return (
    usage.input_tokens * perToken(p.input) +
    usage.output_tokens * perToken(p.output) +
    (usage.cache_read_input_tokens ?? 0) * perToken(p.cacheRead) +
    (usage.cache_creation_input_tokens ?? 0) * perToken(p.cacheWrite)
  );
}

/**
 * Claude via the Messages API with structured outputs. Requests opt into the
 * server-side refusal fallback (`fallbacks: "default"`), so a declined request
 * is retried on Anthropic's recommended fallback model instead of failing.
 */
export class ClaudeClient implements LlmClient {
  private readonly client: Anthropic;

  constructor(
    private readonly model: string,
    client?: Anthropic,
  ) {
    this.client = client ?? new Anthropic();
  }

  async generate<T>(req: LlmRequest<T>): Promise<LlmResult<T>> {
    const content: Anthropic.Beta.BetaContentBlockParam[] = [
      ...(req.images ?? []).map(
        (img): Anthropic.Beta.BetaContentBlockParam =>
          img.type === "url"
            ? { type: "image", source: { type: "url", url: img.url } }
            : { type: "image", source: { type: "base64", media_type: img.mediaType, data: img.data } },
      ),
      { type: "text", text: req.prompt },
    ];

    const res = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: req.maxTokens ?? 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content }],
      output_config: { effort: req.effort ?? "medium", format: betaZodOutputFormat(req.schema) },
    });

    if (res.stop_reason === "refusal") {
      throw new LlmRefusalError(`Model declined the request (${res.stop_details?.category ?? "no category"})`);
    }
    if (res.stop_reason === "max_tokens") {
      throw new Error("Model output was cut off at max_tokens; raise maxTokens for this request.");
    }
    if (res.parsed_output == null) {
      throw new Error("Model returned no parseable structured output.");
    }
    return { data: res.parsed_output as T, costUsd: costOfUsage(res.model, res.usage), model: res.model };
  }
}
