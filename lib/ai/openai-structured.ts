import "server-only";
import type OpenAI from "openai";
import type { Response, ResponseCreateParamsNonStreaming, ResponseInput } from "openai/resources/responses/responses";
import { createOpenAiClient } from "@/lib/ai/openai-provider";
import { toolChoiceFor, turnTools, type ProviderTool, type ProviderUsage, type StructuredProviderAdapter, type StructuredProviderRequest } from "@/lib/ai/structured-provider";
import { checkedAnswer, strictTextFormat } from "@/lib/ai/strict-schema";

/** The answer's text in a response: every output_text part of its messages (a streamed response has no output_text helper). */
export function responseText(response: Pick<Response, "output"> & { output_text?: string }) {
  if (typeof response.output_text === "string" && response.output_text) return response.output_text;
  return response.output.flatMap((item) => item.type === "message" ? item.content.flatMap((part) => part.type === "output_text" ? [part.text] : []) : []).join("");
}

/**
 * The user turn: the text alone, or – with photos (Bilder, 2026-11-21) – the text and each photo as an input_image part. The photos
 * are the server's own prepared JPEGs; the provider stores nothing (store: false).
 */
export function userInput(input: string, images: readonly string[] | undefined): string | ResponseInput {
  if (!images?.length) return input;
  return [{ role: "user", content: [{ type: "input_text", text: input }, ...images.map((url) => ({ type: "input_image" as const, image_url: url, detail: "high" as const }))] }];
}

/**
 * One call to the Responses API (2026-10-24, svar 6): streamed when the request has `onText` – each piece of text is handed on
 * as it arrives, and the finished response (output, usage) is what `response.completed` carries – otherwise one plain call. Either
 * way the caller gets the same finished response, so the token count, the settlement and the tool loop are the same. A failed or
 * cut-off stream throws, and the caller compensates the run as for any provider error.
 */
async function respond(client: OpenAI, params: ResponseCreateParamsNonStreaming, request: Pick<StructuredProviderRequest<unknown>, "onText" | "signal">): Promise<Response> {
  const options = request.signal ? { signal: request.signal } : undefined;
  if (!request.onText) return client.responses.create(params, options);
  const stream = await client.responses.create({ ...params, stream: true }, options);
  let finished: Response | null = null;
  for await (const event of stream) {
    if (event.type === "response.output_text.delta") request.onText(event.delta);
    else if (event.type === "response.completed" || event.type === "response.incomplete") finished = event.response;
    else if (event.type === "response.failed") throw Object.assign(new Error("Leverantören avbröt svaret."), { code: event.response.error?.code ?? "response_failed" });
    else if (event.type === "error") throw Object.assign(new Error("Leverantören avbröt svaret."), { code: event.code ?? "stream_error" });
  }
  if (request.signal?.aborted) throw Object.assign(new Error("Svaret avbröts."), { name: "AbortError" });
  if (!finished) throw new Error("Leverantörens ström tog slut utan ett färdigt svar.");
  return finished;
}

/**
 * The Responses API behind the neutral adapter: a strict schema, nothing stored at the provider. The same adapter serves OpenAI and
 * Azure OpenAI (which speaks the same protocol on its own address): `getClient` says where, `modelFor` maps a route's model to the
 * provider's name for it (on Azure the owner's deployment name), and `plain` leaves out the request fields only OpenAI knows.
 */
export function makeResponsesProvider(config: { id: string; getClient: () => Promise<OpenAI>; modelFor: (model: string) => Promise<string> | string; plain?: boolean }): StructuredProviderAdapter {
  const { getClient, modelFor, plain } = config;
  // Azure (plain) gets none of OpenAI's own fields, not even the prompt cache key (#62 etapp 4 tried it; kept out so a deployment that does
  // not know the field never refuses the call). Azure still caches an identical prefix by itself, which the stable prefix gives.
  const extras = (request: { safetyIdentifier?: string; cacheKey?: string }) => plain ? {} : {
    service_tier: "default" as const,
    ...(request.safetyIdentifier ? { safety_identifier: request.safetyIdentifier } : {}),
    ...(request.cacheKey ? { prompt_cache_key: request.cacheKey } : {}),
  };
  const usageOf = (response: Pick<Response, "usage">): ProviderUsage => {
    if (!response.usage) throw new Error("AI-leverantören returnerade ingen tokenredovisning.");
    return { inputTokens: response.usage.input_tokens, cachedInputTokens: response.usage.input_tokens_details?.cached_tokens ?? 0, outputTokens: response.usage.output_tokens };
  };
  return {
  id: config.id,
  async generateStructured(request) {
    const client = await getClient();
    // Strict JSON Schema without the length keywords strict mode lacks; the answer is fitted and checked (lib/ai/strict-schema.ts).
    const { format, checked } = strictTextFormat(request.schema, request.schemaName);
    const params = {
      model: await modelFor(request.model),
      ...extras(request),
      reasoning: { effort: request.reasoningEffort },
      instructions: request.instructions,
      input: userInput(request.input, request.images),
      max_output_tokens: request.maxOutputTokens,
      store: false as const,
      text: { format },
    };
    // Streamed or not, the same finished response and the same check (2026-12-08: an incomplete answer says why).
    const response = await respond(client, params, request);
    // Checked against the schema here as well, so every adapter gives the same guarantee.
    return { providerResponseId: response.id, output: checkedAnswer(response, responseText(response), request.schema, checked), usage: usageOf(response) };
  },

  /**
   * The model may ask for tools before it answers (fas 1). Nothing is stored at the provider, so every turn sends the
   * question, the earlier calls and their results again; the unchanged start is read from the provider's prompt cache.
   * One call per turn, at most `maxToolCalls` of them, and the last turn may not call a tool at all. The server runs every
   * call (`callTool`) – also when the answer streams.
   */
  async generateWithTools(request) {
    const client = await getClient();
    const asFunction = (tool: ProviderTool) => ({ type: "function" as const, name: tool.name, description: tool.description, parameters: tool.parameters, strict: true });
    const { format, checked } = strictTextFormat(request.schema, request.schemaName);
    const first = userInput(request.input, request.images);
    const input: ResponseInput = typeof first === "string" ? [{ role: "user", content: first }] : [...first];
    const usage: ProviderUsage = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };
    let called = 0;
    const started = Date.now();
    for (let turn = 1; turn <= request.maxToolCalls + 1; turn += 1) {
      const toolChoice = toolChoiceFor(called, request.maxToolCalls, Date.now() - started, request.loopBudgetMs);
      let streamed = false;
      const onText = request.onText;
      const response = await respond(client, {
        model: await modelFor(request.model),
        ...extras(request),
        reasoning: { effort: request.reasoningEffort },
        instructions: request.instructions,
        input,
        max_output_tokens: request.maxOutputTokens,
        // The question's tools, then any find_tools loaded in an earlier turn (#62 etapp 4).
        tools: turnTools(request.tools, request.moreTools?.()).map(asFunction),
        tool_choice: toolChoice,
        parallel_tool_calls: false,
        // Without stored state the model's reasoning between turns travels with the request, encrypted.
        include: ["reasoning.encrypted_content"],
        store: false,
        text: { format },
      }, { signal: request.signal, onText: onText ? (delta) => { streamed = true; onText(delta); } : undefined });
      const turnUsage = usageOf(response);
      usage.inputTokens += turnUsage.inputTokens;
      usage.cachedInputTokens += turnUsage.cachedInputTokens;
      usage.outputTokens += turnUsage.outputTokens;
      // A turn cut off by the output limit may hold a half call: nothing is run, the answer fails with the reason (2026-12-08).
      if (response.status === "incomplete") checkedAnswer(response, "", request.schema, checked);
      const calls = response.output.filter((item) => item.type === "function_call");
      if (!calls.length) return { providerResponseId: response.id, output: checkedAnswer(response, responseText(response), request.schema, checked), usage, turns: turn };
      // Text streamed in a turn that then called a tool is not the answer: the chat clears it.
      if (streamed) request.onTextReset?.();
      // The model's reasoning and its calls go back as they came; nothing else can appear before a tool call.
      for (const item of response.output) if (item.type === "reasoning" || item.type === "function_call") input.push(item);
      for (const call of calls) {
        called += 1;
        // The server decides what the call may do; past the limit it is answered without being run.
        const output = called <= request.maxToolCalls ? await request.callTool(call.name, call.arguments) : JSON.stringify({ error: "Gränsen för verktygsanrop är nådd." });
        input.push({ type: "function_call_output", call_id: call.call_id, output });
      }
    }
    throw new Error("AI-leverantören gav inget slutligt svar inom tillåtet antal steg.");
  },
};
}

/** Workflow's OpenAI provider behind the neutral adapter. */
export const openAiStructuredProvider: StructuredProviderAdapter = makeResponsesProvider({ id: "OPENAI_RESPONSES", getClient: createOpenAiClient, modelFor: (model) => model });
