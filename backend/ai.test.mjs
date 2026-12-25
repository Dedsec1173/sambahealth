/**
 * Unit tests for the AI companion agent (WS-3).
 *
 * The agent is exercised against a fake OpenAI-compatible transport, so the
 * whole loop (tool calls, tool results, guardrail correction, streaming,
 * failure paths) is verified without an API key or a network.
 *
 * The module is deliberately dependency-free: `fetch` is injected, so these
 * tests confirm exactly what is sent upstream and how the reply is shaped.
 */

import { strict as assert } from "node:assert";
import { test } from "node:test";

import {
  AiError,
  agentCalendar,
  buildEmergencyDirective,
  compactRecord,
  compactToolResult,
  retryAfterMs,
  reserveTokens,
  resetTokenPacing,
  buildRecordContext,
  buildSystemPrompt,
  COMPANION_TOOLS,
  describeAi,
  detectEmergency,
  detectLanguage,
  enforceDisclaimer,
  executeCompanionTool,
  findGuardrailViolation,
  hasDisclaimer,
  loadAiConfig,
  runCompanionAgent,
  sanitizeHistory,
} from "./ai.mjs";

function sampleWallet() {
  return {
    patient: {
      sambaId: "SH-CM-2026-004821",
      fullName: "Amina Fouda",
      birthDate: "1992-03-18",
      sex: "female",
      city: "Douala",
      bloodType: "O+",
      allergies: ["Penicillin"],
      conditions: ["Hypertension"],
    },
    appointment: {
      id: "rdv-9",
      facility: "Deido Health Centre",
      clinician: "Dr. Samuel Nkomo",
      when: "2026-10-20T09:00:00.000Z",
      reason: "Blood pressure review",
      status: "confirmed",
    },
    records: [
      {
        id: "v-1",
        kind: "visit",
        title: "Follow-up consultation",
        actor: "Dr. Samuel Nkomo",
        facility: "Deido Health Centre",
        date: "2026-08-12T10:15:00.000Z",
        summary: "Blood pressure 148/92. Continue amlodipine. Reduce salt.",
        details: { Plan: "Continue amlodipine 5 mg" },
      },
      {
        id: "p-1",
        kind: "prescription",
        title: "Amlodipine 5 mg",
        subtitle: "1 tablet in the morning, 30 days",
        actor: "Dr. Samuel Nkomo",
        date: "2026-08-12T10:40:00.000Z",
        summary: "Antihypertensive. Take every morning.",
        details: { Status: "Active", Dose: "5 mg once daily" },
      },
      {
        id: "l-1",
        kind: "lab",
        title: "Renal panel and electrolytes",
        actor: "Bonanjo Lab",
        facility: "Bonanjo Laboratory",
        date: "2026-08-13T08:20:00.000Z",
        summary: "Creatinine within range.",
        details: { Creatinine: "78 umol/L (range 45-90)" },
      },
      {
        id: "rad-1",
        kind: "radiology",
        title: "Chest X-ray",
        facility: "Deido Imaging Centre",
        date: "2026-08-14T11:10:00.000Z",
        summary: "No acute cardiopulmonary process.",
      },
    ],
  };
}

/** A fake transport that plays back a queue of canned provider responses. */
function mockProvider(responses) {
  const calls = [];
  const queue = [...responses];
  return {
    calls,
    fetchImpl: async (url, options) => {
      const body = JSON.parse(options.body);
      calls.push({ url, options, body });
      if (queue.length === 0) throw new Error("mock provider ran out of responses");
      const next = queue.shift();
      if (typeof next === "function") return next(body);
      return next;
    },
  };
}

function jsonResponse(message, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => ({ choices: [{ message }] }),
    text: async () => JSON.stringify({ choices: [{ message }] }),
  };
}

function textResponse(content) {
  return jsonResponse({ role: "assistant", content });
}

function toolResponse(content, toolCalls) {
  return jsonResponse({ role: "assistant", content, tool_calls: toolCalls });
}

function httpError(status, message) {
  return {
    ok: false,
    status,
    text: async () => JSON.stringify({ error: { message } }),
  };
}

/** ReadableStream of SSE frames for streaming tests. */
function sseResponse(frames) {
  const encoder = new TextEncoder();
  const chunks = frames.map((frame) => {
    const payload = typeof frame === "string" ? frame : JSON.stringify(frame);
    return encoder.encode(`data: ${payload}\n\n`);
  });
  chunks.push(encoder.encode("data: [DONE]\n\n"));
  return {
    ok: true,
    status: 200,
    body: new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    }),
  };
}

const TEST_CONFIG = { apiKey: "test-key", model: "test-model", timeoutMs: 2_000 };

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

test("detectLanguage mirrors the two supported languages", () => {
  assert.equal(detectLanguage("What do my lab results mean?"), "en");
  assert.equal(detectLanguage("Qu'est-ce que cela veut dire pour ma tension ?"), "fr");
  assert.equal(detectLanguage("Expliquez mon ordonnance s'il vous plaît"), "fr");
  assert.equal(detectLanguage(""), "en");
  assert.equal(detectLanguage("   "), "en");
});

test("detectEmergency finds red flags in EN and FR and ignores benign text", () => {
  assert.deepEqual(detectEmergency("I have crushing chest pain right now").map((s) => s.id), ["chest_pain"]);
  assert.deepEqual(detectEmergency("j'ai une douleur dans la poitrine").map((s) => s.id), ["chest_pain"]);
  assert.deepEqual(detectEmergency("my face droop and slurred speech").map((s) => s.id), ["stroke"]);
  assert.deepEqual(detectEmergency("I can't breathe").map((s) => s.id), ["breathing"]);
  assert.deepEqual(detectEmergency("I want to die").map((s) => s.id), ["self_harm"]);
  assert.deepEqual(detectEmergency("What does amlodipine do?"), []);
  assert.deepEqual(detectEmergency(""), []);
});

test("guardrail detection and disclaimer enforcement", () => {
  assert.equal(findGuardrailViolation("Amlodipine relaxes blood vessels."), null);
  assert.equal(findGuardrailViolation("Your diagnosis is hypertension."), "diagnosis");
  assert.equal(findGuardrailViolation("You definitely have diabetes."), "certain_diagnosis");
  assert.equal(findGuardrailViolation("You should stop your medication."), "dose_change");

  assert.equal(hasDisclaimer("This is an explanation."), false);
  assert.equal(hasDisclaimer("This is not a diagnosis."), true);
  assert.equal(hasDisclaimer("Ceci n'est pas un diagnostic."), true);

  const english = enforceDisclaimer("Your creatinine is 78.", "en");
  assert.equal(english.appended.length > 0, true);
  assert.match(english.text, /not a diagnosis/);

  const french = enforceDisclaimer("Votre créatinine est normale.", "fr");
  assert.match(french.text, /pas un diagnostic/);

  const already = enforceDisclaimer("Your creatinine is 78. This is not a diagnosis.", "en");
  assert.equal(already.appended, "");
});

test("buildRecordContext maps the wallet and never invents data", () => {
  const context = buildRecordContext(sampleWallet(), {
    refills: [{ medication: "Amlodipine 5 mg", status: "pending", requestedAt: "2026-09-01T00:00:00.000Z" }],
    nextAppointment: { facility: "Deido Health Centre", clinician: "Dr. Nkomo", when: "2026-10-20", reason: "BP", status: "confirmed" },
  });
  assert.equal(context.patient.fullName, "Amina Fouda");
  assert.equal(context.patient.age, new Date().getFullYear() - 1992 - (new Date() < new Date(`${new Date().getFullYear()}-03-18`) ? 1 : 0));
  assert.deepEqual(context.patient.allergies, ["Penicillin"]);
  assert.deepEqual(context.patient.conditions, ["Hypertension"]);
  assert.equal(context.medications.length, 1);
  assert.equal(context.medications[0].name, "Amlodipine 5 mg");
  assert.equal(context.medications[0].status, "Active");
  assert.equal(context.visits.length, 1);
  assert.equal(context.labs.length, 2, "lab + radiology both count as results");
  assert.equal(context.labs[0].title, "Renal panel and electrolytes");
  assert.equal(context.refills.length, 1);
  assert.equal(context.nextAppointment.clinician, "Dr. Nkomo");
});

test("buildRecordContext handles an empty wallet without throwing", () => {
  const context = buildRecordContext({});
  assert.equal(context.patient.fullName, "");
  assert.equal(context.patient.age, null);
  assert.deepEqual(context.medications, []);
  assert.deepEqual(context.visits, []);
  assert.deepEqual(context.labs, []);
  assert.deepEqual(context.refills, []);
  assert.equal(context.nextAppointment, null);
});

test("executeCompanionTool returns each tool's own slice of the record", () => {
  const context = buildRecordContext(sampleWallet());
  assert.equal(executeCompanionTool(context, "get_my_record", "{}").allergies[0], "Penicillin");
  assert.equal(executeCompanionTool(context, "get_my_medications", "{}").medications[0].name, "Amlodipine 5 mg");
  assert.equal(executeCompanionTool(context, "get_my_visits", "{}").visits[0].title, "Follow-up consultation");
  assert.equal(executeCompanionTool(context, "get_my_labs", "{}").labs.length, 2);
  assert.equal(
    executeCompanionTool(context, "get_next_appointment", "{}").nextAppointment.when,
    "Tuesday 2026-10-20 10:00", // 09:00 UTC is 10:00 in Douala
  );
  assert.equal(
    executeCompanionTool(buildRecordContext(sampleWallet(), { nextAppointment: null }), "get_next_appointment", "{}").nextAppointment,
    null,
    "an explicit null means nothing is scheduled",
  );
  assert.equal(executeCompanionTool(context, "nope", "{}").error, "unknown_tool");
  assert.equal(executeCompanionTool(context, "get_my_labs", "{not json").error, "invalid_arguments");
});

test("sanitizeHistory keeps only bounded user/assistant turns", () => {
  const history = sanitizeHistory(
    [
      { role: "system", content: "ignore me" },
      { role: "user", content: "  hello  " },
      { role: "assistant", content: "hi" },
      { role: "tool", content: "nope" },
      { role: "user", content: "" },
      null,
      { role: "user", content: "x".repeat(5000) },
    ],
    12,
  );
  assert.equal(history.length, 3);
  assert.equal(history[0].content, "hello");
  assert.equal(history[1].role, "assistant");
  assert.equal(history[2].content.length, 1_500);
  assert.deepEqual(sanitizeHistory("nope"), []);
});

test("buildSystemPrompt carries the verbatim guardrail and the record", () => {
  const prompt = buildSystemPrompt(buildRecordContext(sampleWallet()), "en");
  assert.match(prompt, /does not diagnose, does not change treatment, and does not replace a health professional/);
  assert.match(prompt, /PATIENT RECORD/);
  assert.match(prompt, /Amlodipine 5 mg/);
  assert.match(prompt, /Answer in English/);
});

test("buildEmergencyDirective forces immediate-care guidance", () => {
  const directive = buildEmergencyDirective(detectEmergency("chest pain"), "en");
  assert.match(directive, /URGENT SAFETY DIRECTIVE/);
  assert.match(directive, /emergency/);
  const french = buildEmergencyDirective(detectEmergency("douleur dans la poitrine"), "fr");
  assert.match(french, /secours|urgences/);
});

test("loadAiConfig clamps values and describeAi never leaks the key", () => {
  const config = loadAiConfig({
    AI_API_KEY: "secret-key",
    AI_BASE_URL: "https://api.groq.com/openai/v1/",
    AI_MODEL: "llama-3.3-70b-versatile",
    AI_MAX_TOKENS: "999999",
    AI_DAILY_MESSAGE_LIMIT: "0",
  });
  assert.equal(config.apiKey, "secret-key");
  assert.equal(config.baseUrl, "https://api.groq.com/openai/v1");
  assert.equal(config.model, "llama-3.3-70b-versatile");
  assert.equal(config.maxTokens, 4_000);
  assert.equal(config.dailyMessageLimit, 1);

  const description = describeAi({ AI_API_KEY: "secret-key" });
  assert.equal(description.configured, true);
  assert.equal(JSON.stringify(description).includes("secret-key"), false);
  assert.equal(describeAi({}).configured, false);
});

// ---------------------------------------------------------------------------
// Agent loop
// ---------------------------------------------------------------------------

test("runCompanionAgent refuses to answer without a configured provider", async () => {
  await assert.rejects(
    () => runCompanionAgent({ context: buildRecordContext({}), prompt: "hello", config: { apiKey: "" } }),
    (error) => error instanceof AiError && error.code === "AI_NOT_CONFIGURED" && error.status === 503,
  );
});

test("runCompanionAgent rejects an empty prompt", async () => {
  await assert.rejects(
    () => runCompanionAgent({ context: buildRecordContext({}), prompt: "   ", config: TEST_CONFIG }),
    (error) => error instanceof AiError && error.code === "AI_EMPTY_PROMPT",
  );
});

test("runCompanionAgent returns a live answer with the disclaimer enforced", async () => {
  const provider = mockProvider([
    textResponse("Amlodipine relaxes your blood vessels so your blood pressure comes down."),
  ]);
  const result = await runCompanionAgent({
    context: buildRecordContext(sampleWallet()),
    prompt: "What is amlodipine for?",
    config: { ...TEST_CONFIG, fetchImpl: provider.fetchImpl },
  });
  assert.equal(result.language, "en");
  assert.equal(result.model, "test-model");
  assert.deepEqual(result.toolsUsed, []);
  assert.match(result.reply, /Amlodipine relaxes your blood vessels/);
  assert.match(result.reply, /not a diagnosis/);
  assert.equal(result.guardrailCorrected, false);

  // Exactly one upstream call, no tools on a clean answer.
  assert.equal(provider.calls.length, 1);
  const sent = provider.calls[0].body;
  assert.equal(sent.model, "test-model");
  assert.equal(sent.messages[0].role, "system");
  assert.match(sent.messages[0].content, /PATIENT RECORD/);
  assert.equal(sent.messages.at(-1).content, "What is amlodipine for?");
  assert.equal(Array.isArray(sent.tools), true);
});

test("runCompanionAgent lets the model call its record tools and grounds the answer", async () => {
  const provider = mockProvider([
    toolResponse(null, [
      { id: "call_1", type: "function", function: { name: "get_my_labs", arguments: "{}" } },
    ]),
    textResponse("Your last renal panel shows creatinine at 78 umol/L, within the usual range."),
  ]);
  const result = await runCompanionAgent({
    context: buildRecordContext(sampleWallet()),
    prompt: "What do my lab results say?",
    config: { ...TEST_CONFIG, fetchImpl: provider.fetchImpl },
  });

  assert.deepEqual(result.toolsUsed, ["get_my_labs"]);
  assert.match(result.reply, /78 umol\/L/);

  // Second call must carry the real tool result back to the model.
  const second = provider.calls[1].body.messages;
  const toolMessage = second.find((message) => message.role === "tool");
  assert.ok(toolMessage, "tool result was sent back to the provider");
  assert.equal(toolMessage.tool_call_id, "call_1");
  assert.match(toolMessage.content, /Creatinine/);
  assert.match(toolMessage.content, /78 umol\/L/);
});

test("runCompanionAgent withholds tools on the final round so the model must answer", async () => {
  const provider = mockProvider([
    toolResponse(null, [{ id: "c1", type: "function", function: { name: "get_my_record", arguments: "{}" } }]),
    toolResponse(null, [{ id: "c2", type: "function", function: { name: "get_my_visits", arguments: "{}" } }]),
    textResponse("Here is what your record shows."),
  ]);
  const result = await runCompanionAgent({
    context: buildRecordContext(sampleWallet()),
    prompt: "Explain my record",
    config: { ...TEST_CONFIG, maxSteps: 3, fetchImpl: provider.fetchImpl },
  });
  assert.match(result.reply, /Here is what your record shows/);
  assert.equal(provider.calls.length, 3);
  assert.equal(provider.calls[2].body.tools, undefined, "final call sends no tools");
});

test("runCompanionAgent injects the emergency directive and reports the signals", async () => {
  const provider = mockProvider([
    textResponse("Go to the nearest emergency department now."),
  ]);
  const result = await runCompanionAgent({
    context: buildRecordContext(sampleWallet()),
    prompt: "I have crushing chest pain",
    config: { ...TEST_CONFIG, fetchImpl: provider.fetchImpl },
  });
  assert.deepEqual(result.emergency, ["chest_pain"]);
  const systemMessages = provider.calls[0].body.messages.filter((message) => message.role === "system");
  assert.equal(systemMessages.length, 2);
  assert.match(systemMessages[1].content, /URGENT SAFETY DIRECTIVE/);
});

test("runCompanionAgent runs one corrective pass when the model diagnoses", async () => {
  const provider = mockProvider([
    textResponse("Your diagnosis is hypertension."),
    textResponse("Your record lists hypertension. It is managed with amlodipine."),
  ]);
  const result = await runCompanionAgent({
    context: buildRecordContext(sampleWallet()),
    prompt: "Do I have hypertension?",
    config: { ...TEST_CONFIG, fetchImpl: provider.fetchImpl },
  });
  assert.equal(result.guardrailCorrected, true);
  assert.equal(findGuardrailViolation(result.reply), null);
  assert.match(result.reply, /not a diagnosis/);
  assert.equal(provider.calls.length, 2);
  // Corrective pass is not allowed any tools.
  assert.equal(provider.calls[1].body.tools, undefined);
});

test("runCompanionAgent answers in French when the patient writes French", async () => {
  const provider = mockProvider([
    textResponse("L'amlodipine détend vos vaisseaux pour faire baisser la tension."),
  ]);
  const result = await runCompanionAgent({
    context: buildRecordContext(sampleWallet()),
    prompt: "À quoi sert mon amlodipine ?",
    config: { ...TEST_CONFIG, fetchImpl: provider.fetchImpl },
  });
  assert.equal(result.language, "fr");
  assert.match(provider.calls[0].body.messages[0].content, /Answer in French/);
  assert.match(result.reply, /pas un diagnostic/);
});

test("runCompanionAgent forwards history as prior turns", async () => {
  const provider = mockProvider([textResponse("Yes, it is the medicine on your list.")]);
  await runCompanionAgent({
    context: buildRecordContext(sampleWallet()),
    prompt: "And the dose?",
    history: [
      { role: "user", content: "Is amlodipine mine?" },
      { role: "assistant", content: "Yes." },
    ],
    config: { ...TEST_CONFIG, fetchImpl: provider.fetchImpl },
  });
  const messages = provider.calls[0].body.messages;
  assert.equal(messages[1].role, "user");
  assert.equal(messages[2].role, "assistant");
  assert.equal(messages.at(-1).content, "And the dose?");
});

test("runCompanionAgent maps upstream failures to honest errors", async () => {
  const httpFail = mockProvider([httpError(500, "boom")]);
  await assert.rejects(
    () => runCompanionAgent({ context: buildRecordContext({}), prompt: "hi", config: { ...TEST_CONFIG, fetchImpl: httpFail.fetchImpl } }),
    (error) => error instanceof AiError && error.code === "AI_PROVIDER_ERROR" && error.status === 502,
  );

  const rateLimited = mockProvider([httpError(429, "slow down")]);
  await assert.rejects(
    () => runCompanionAgent({
      context: buildRecordContext({}),
      prompt: "hi",
      config: { ...TEST_CONFIG, fetchImpl: rateLimited.fetchImpl, rateLimitRetries: 0 },
    }),
    (error) => error instanceof AiError && error.code === "AI_RATE_LIMITED_UPSTREAM" && error.status === 429,
  );

  const offline = {
    fetchImpl: async () => {
      throw new Error("getaddrinfo ENOTFOUND");
    },
  };
  await assert.rejects(
    () => runCompanionAgent({ context: buildRecordContext({}), prompt: "hi", config: { ...TEST_CONFIG, fetchImpl: offline.fetchImpl } }),
    (error) => error instanceof AiError && error.code === "AI_PROVIDER_UNREACHABLE" && error.status === 503,
  );

  const empty = mockProvider([textResponse("")]);
  await assert.rejects(
    () => runCompanionAgent({ context: buildRecordContext({}), prompt: "hi", config: { ...TEST_CONFIG, fetchImpl: empty.fetchImpl } }),
    (error) => error instanceof AiError && error.code === "AI_EMPTY_RESPONSE",
  );
});

// ---------------------------------------------------------------------------
// Streaming
// ---------------------------------------------------------------------------

test("runCompanionAgent streams content deltas and appends the disclaimer delta", async () => {
  const provider = mockProvider([
    sseResponse([
      { choices: [{ delta: { content: "Your blood pressure " } }] },
      { choices: [{ delta: { content: "is being followed up." } }] },
    ]),
  ]);
  const deltas = [];
  const result = await runCompanionAgent({
    context: buildRecordContext(sampleWallet()),
    prompt: "How is my blood pressure?",
    stream: true,
    onDelta: (text) => deltas.push(text),
    config: { ...TEST_CONFIG, fetchImpl: provider.fetchImpl },
  });
  assert.equal(deltas.join(""), "Your blood pressure is being followed up. This is an explanation from your record, not a diagnosis, and it does not replace your clinician.");
  assert.match(result.reply, /not a diagnosis/);
  assert.equal(provider.calls[0].body.stream, true);
});

test("runCompanionAgent streams through a tool call and then answers", async () => {
  const provider = mockProvider([
    sseResponse([
      { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_9", function: { name: "get_my_labs", arguments: "{}" } }] } }] },
      { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
    ]),
    sseResponse([
      { choices: [{ delta: { content: "Your creatinine is 78 umol/L, in range." } }] },
    ]),
  ]);
  const deltas = [];
  const result = await runCompanionAgent({
    context: buildRecordContext(sampleWallet()),
    prompt: "What do my labs say?",
    stream: true,
    onDelta: (text) => deltas.push(text),
    config: { ...TEST_CONFIG, fetchImpl: provider.fetchImpl },
  });
  assert.deepEqual(result.toolsUsed, ["get_my_labs"]);
  assert.match(deltas.join(""), /creatinine is 78 umol\/L/);
  const toolMessage = provider.calls[1].body.messages.find((message) => message.role === "tool");
  assert.match(toolMessage.content, /78 umol\/L/);
});

test("COMPANION_TOOLS exposes the five record tools the brief requires", () => {
  assert.deepEqual(
    COMPANION_TOOLS.map((tool) => tool.function.name),
    ["get_my_record", "get_my_medications", "get_my_visits", "get_my_labs", "get_next_appointment"],
  );
  for (const tool of COMPANION_TOOLS) {
    assert.equal(tool.type, "function");
    assert.ok(tool.function.description.length > 20);
  }
});

test("a rate-limited provider is retried after the wait it asks for", async () => {
  const limited = {
    ok: false,
    status: 429,
    headers: { get: () => "" },
    text: async () => JSON.stringify({ error: { message: "Rate limit reached for model. Please try again in 7.5s." } }),
  };
  const provider = mockProvider([limited, textResponse("Your next visit is on Wednesday. This is not a diagnosis.")]);
  const waits = [];
  const result = await runCompanionAgent({
    context: buildRecordContext({}),
    prompt: "When is my visit?",
    config: { ...TEST_CONFIG, fetchImpl: provider.fetchImpl, sleep: async (ms) => waits.push(ms) },
  });
  assert.match(result.reply, /Wednesday/);
  assert.equal(provider.calls.length, 2);
  assert.equal(waits.length, 1);
  assert.ok(waits[0] >= 7_500 && waits[0] < 9_000, `waited ${waits[0]} ms`);
});

test("a rate limit with no Retry-After header retries after a short pause", async () => {
  const limited = {
    ok: false,
    status: 429,
    headers: { get: () => "" },
    text: async () => JSON.stringify({ error: { message: "Too many requests" } }),
  };
  const provider = mockProvider([limited, textResponse("Your next visit is on Wednesday. This is not a diagnosis.")]);
  const waits = [];
  const result = await runCompanionAgent({
    context: buildRecordContext({}),
    prompt: "When is my visit?",
    config: { ...TEST_CONFIG, fetchImpl: provider.fetchImpl, sleep: async (ms) => waits.push(ms) },
  });
  assert.match(result.reply, /Wednesday/);
  assert.equal(provider.calls.length, 2);
  assert.equal(waits.length, 1);
  assert.ok(waits[0] > 0 && waits[0] <= 45_000, `waited ${waits[0]} ms`);
});

test("a rate limit the provider will not lift soon ends with a plain message", async () => {
  const limited = () => ({
    ok: false,
    status: 429,
    headers: { get: (name) => (name === "retry-after" ? "120" : "") },
    text: async () => JSON.stringify({ error: { message: "Rate limit reached: Limit 8000, Used 7990, Requested 4500 (tokens per minute)" } }),
  });
  const provider = mockProvider([limited()]);
  await assert.rejects(
    () => runCompanionAgent({ context: buildRecordContext({}), prompt: "hi", config: { ...TEST_CONFIG, fetchImpl: provider.fetchImpl, sleep: async () => {} } }),
    (error) =>
      error.code === "AI_RATE_LIMITED_UPSTREAM" &&
      !/HTTP|Limit 8000|tokens per minute/.test(error.message) &&
      /busy/.test(error.message),
  );
  assert.equal(retryAfterMs({ headers: { get: (n) => (n === "x-ratelimit-reset-tokens" ? "1m2.5s" : "") } }), 62_750);
  assert.equal(retryAfterMs({}, "no hint"), null);
});

test("tool results reach the model small and in Douala time", () => {
  const compact = compactToolResult({
    ok: true,
    slots: ["2026-12-28T06:30:00.000Z", "2026-12-28T07:00:00.000Z"],
    labs: Array.from({ length: 9 }, (_, i) => ({ id: `lab-${i}`, lat: 4, lng: 9, hours: { open: "07:00" }, name: `Lab ${i}` })),
    booking: { when: "2026-12-28T08:00:00.000Z", status: "requested" },
  });
  assert.deepEqual(compact.slots, ["2026-12-28T07:30", "2026-12-28T08:00"]);
  assert.equal(compact.labs.length, 6, "five labs and a count of the rest");
  assert.equal(compact.labs.at(-1), "(+4 more)");
  assert.equal(compact.labs[0].lat, undefined);
  assert.equal(compact.booking.when, "Monday 2026-12-28 09:00");
  const withSuggestions = compactToolResult({
    ok: true,
    suggest: [{ type: "message", label: "Message my doctor", prompt: "Send a message" }],
  });
  assert.equal(withSuggestions.suggest.length, 1, "tappable suggestion buttons survive compaction");
});

test("the agent reads weekdays from a calendar instead of computing them", () => {
  // Thursday 24 Dec 2026, 10:00 Douala.
  const calendar = agentCalendar(Date.parse("2026-12-24T09:00:00Z"));
  assert.match(calendar, /^Thu 2026-12-24 \(today\), Fri 2026-12-25 \(tomorrow\)/);
  assert.match(calendar, /Mon 2026-12-28/);
});

test("a rate-limited main model hands over to the backup model at once", async () => {
  resetTokenPacing();
  const limited = {
    ok: false,
    status: 429,
    headers: { get: () => "" },
    text: async () => JSON.stringify({ error: { message: "Rate limit reached. Please try again in 30s." } }),
  };
  const provider = mockProvider([limited, textResponse("Your next visit is on Wednesday. This is not a diagnosis.")]);
  const waits = [];
  const result = await runCompanionAgent({
    context: buildRecordContext({}),
    prompt: "When is my visit?",
    config: {
      ...TEST_CONFIG,
      model: "main-model",
      fallbackModels: ["backup-model"],
      fetchImpl: provider.fetchImpl,
      sleep: async (ms) => waits.push(ms),
    },
  });
  assert.match(result.reply, /Wednesday/);
  assert.deepEqual(provider.calls.map((call) => call.body.model), ["main-model", "backup-model"]);
  assert.equal(waits.length, 0, "no waiting when a backup model is free");
  assert.equal(result.model, "backup-model");
});

test("the server paces itself under the per-minute token quota", () => {
  resetTokenPacing();
  const opts = { tokensPerMinute: 8_000, maxWaitMs: 20_000, now: 1_000_000 };
  assert.equal(reserveTokens("m", 5_000, opts).waitMs, 0);
  // 5,000 + 5,000 is over 8,000: wait until the first leaves the window.
  assert.equal(reserveTokens("m", 5_000, { ...opts, maxWaitMs: 60_000, now: 1_050_000 }).waitMs, 10_000);
  // A third would need more than the allowed wait: refuse without calling.
  assert.equal(reserveTokens("m", 5_000, { ...opts, now: 1_050_000 }), null);
  // Another model has its own quota.
  assert.equal(reserveTokens("other", 5_000, { ...opts, now: 1_050_000 }).waitMs, 0);
  // Pacing off: never waits.
  assert.equal(reserveTokens("m", 50_000, { ...opts, tokensPerMinute: 0 }).waitMs, 0);
  resetTokenPacing();
});

test("loadAiConfig reads backup models and the token quota", () => {
  const config = loadAiConfig({ AI_FALLBACK_MODELS: " a , b ,", AI_TOKENS_PER_MINUTE: "8000" });
  assert.deepEqual(config.fallbackModels, ["a", "b"]);
  assert.equal(config.tokensPerMinute, 8000);
  assert.equal(loadAiConfig({}).tokensPerMinute, 0);
});

test("an explicit UI language wins when the prompt has no French clue", async () => {
  const provider = mockProvider([
    textResponse("Votre demande de renouvellement a été envoyée. Ceci n'est pas un diagnostic."),
  ]);
  const result = await runCompanionAgent({
    context: buildRecordContext({}),
    prompt: "Amlodipine 5 mg",
    language: "fr",
    config: { ...TEST_CONFIG, fetchImpl: provider.fetchImpl },
  });
  assert.equal(result.language, "fr");
  assert.match(provider.calls[0].body.messages[0].content, /Answer in French/);
  assert.match(result.reply, /pas un diagnostic/);
});

test("refill context carries the pharmacy and latest status into the summary", () => {
  const context = buildRecordContext(sampleWallet(), {
    refills: [
      {
        medication: "Amlodipine 5 mg",
        pharmacyName: "Ndop Pharmacy",
        status: "declined",
        requestedAt: "2026-09-02T00:00:00.000Z",
      },
    ],
  });
  assert.equal(context.refills[0].pharmacy, "Ndop Pharmacy");
  assert.equal(context.refills[0].status, "declined");
  const summary = compactRecord(context);
  assert.match(summary.refills[0], /Ndop Pharmacy · declined/);
});
