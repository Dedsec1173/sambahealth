// The companion as an agent: with patient actions wired in, the model gets the
// action tools, can chain them (search, then book), and the reply reports the
// actions it performed so the app can show "Open booking" chips. Runs against
// a fake OpenAI-compatible transport: no key, no network.
import { strict as assert } from "node:assert";
import { test } from "node:test";

import {
  AGENT_TOOLS,
  COMPANION_TOOLS,
  buildAgentPrompt,
  buildRecordContext,
  runAgentTool,
  runCompanionAgent,
} from "./ai.mjs";

const CONFIG = { apiKey: "test-key", model: "test-model", timeoutMs: 2_000 };

function reply(message) {
  const payload = { choices: [{ message }] };
  return { ok: true, status: 200, json: async () => payload, text: async () => JSON.stringify(payload) };
}

function provider(responses) {
  const calls = [];
  const queue = [...responses];
  return {
    calls,
    fetchImpl: async (_url, options) => {
      calls.push(JSON.parse(options.body));
      if (!queue.length) throw new Error("fake provider ran out of responses");
      return queue.shift();
    },
  };
}

function toolCall(id, name, args) {
  return { id, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

test("agent tools are offered only when patient actions are wired in", async () => {
  const plain = provider([reply({ role: "assistant", content: "Hello." })]);
  await runCompanionAgent({ context: buildRecordContext({}), prompt: "hi", config: { ...CONFIG, fetchImpl: plain.fetchImpl } });
  const plainNames = plain.calls[0].tools.map((tool) => tool.function.name);
  assert.deepEqual(plainNames, COMPANION_TOOLS.map((tool) => tool.function.name));

  const agent = provider([reply({ role: "assistant", content: "Hello." })]);
  await runCompanionAgent({
    context: buildRecordContext({}),
    prompt: "hi",
    actions: {},
    config: { ...CONFIG, fetchImpl: agent.fetchImpl },
  });
  const names = agent.calls[0].tools.map((tool) => tool.function.name);
  for (const wanted of ["search_labs", "book_lab_visit", "search_pharmacies", "request_refill", "set_reminder", "book_doctor_visit", "lookup_medication"]) {
    assert.ok(names.includes(wanted), `${wanted} is offered`);
  }
  assert.equal(names.length, COMPANION_TOOLS.length + AGENT_TOOLS.length);
  const refillTool = agent.calls[0].tools.find((tool) => tool.function.name === "request_refill");
  assert.deepEqual(
    refillTool.function.parameters.required,
    ["medication", "pharmacy_id"],
    "a refill tool call must name the pharmacy the patient chose",
  );
  assert.match(agent.calls[0].messages[0].content, /AGENT MODE/);
});

test("the agent chains a lab search and a booking, and reports the action", async () => {
  const seen = [];
  const actions = {
    search_labs: async (args) => {
      seen.push(["search_labs", args]);
      return { ok: true, labs: [{ id: "clin-bonanjo", name: "Bonanjo Lab", distanceKm: 1.2, bookable: true }] };
    },
    book_lab_visit: async (args) => {
      seen.push(["book_lab_visit", args]);
      return {
        ok: true,
        booking: { id: "b1", status: "requested" },
        action: { type: "lab_booking", label: "Open booking", route: "/labs?booking=b1" },
      };
    },
  };
  const fake = provider([
    reply({ role: "assistant", content: null, tool_calls: [toolCall("c1", "search_labs", { exams: ["nfs", "glycemie"] })] }),
    reply({
      role: "assistant",
      content: null,
      tool_calls: [toolCall("c2", "book_lab_visit", { labId: "clin-bonanjo", when: "2030-01-07T08:30", exams: ["nfs"] })],
    }),
    reply({ role: "assistant", content: "I asked Bonanjo Lab for Monday 08:30. The lab will confirm." }),
  ]);
  const result = await runCompanionAgent({
    context: buildRecordContext({}),
    prompt: "Book my blood test at the nearest lab on Monday 8:30",
    actions,
    config: { ...CONFIG, fetchImpl: fake.fetchImpl },
  });
  assert.deepEqual(seen.map(([name]) => name), ["search_labs", "book_lab_visit"]);
  assert.equal(seen[1][1].labId, "clin-bonanjo");
  assert.deepEqual(result.toolsUsed, ["search_labs", "book_lab_visit"]);
  assert.deepEqual(result.actions, [
    { type: "lab_booking", label: "Open booking", route: "/labs?booking=b1", tool: "book_lab_visit" },
  ]);
  assert.match(result.reply, /Bonanjo Lab/);
  // The tool output went back to the model as a tool message.
  const toolMessages = fake.calls[2].messages.filter((message) => message.role === "tool");
  assert.equal(toolMessages.length, 2);
  assert.match(toolMessages[1].content, /"status":"requested"/);
});

test("a failed action is reported to the model, never shown as done", async () => {
  const fake = provider([
    reply({ role: "assistant", content: null, tool_calls: [toolCall("c1", "request_refill", { medication: "Zestoretic" })] }),
    reply({ role: "assistant", content: "Zestoretic is not one of your prescriptions; I can message your doctor." }),
  ]);
  const result = await runCompanionAgent({
    context: buildRecordContext({}),
    prompt: "Renew my Zestoretic",
    actions: {
      request_refill: async () => ({ ok: false, error: "Zestoretic is not one of the prescriptions in your wallet." }),
    },
    config: { ...CONFIG, fetchImpl: fake.fetchImpl },
  });
  assert.deepEqual(result.actions, []);
  assert.match(fake.calls[1].messages.at(-1).content, /not one of the prescriptions/);
});

test("runAgentTool guards bad arguments, thrown errors and unknown tools", async () => {
  const actions = {
    set_reminder: async () => {
      throw new Error("store offline");
    },
  };
  assert.deepEqual(await runAgentTool({}, actions, "set_reminder", "{not json"), {
    tool: "set_reminder",
    ok: false,
    error: "invalid_arguments",
  });
  const thrown = await runAgentTool({}, actions, "set_reminder", "{}");
  assert.equal(thrown.ok, false);
  assert.match(thrown.error, /store offline/);
  // An agent tool without a handler falls back to the read-only tool runner.
  const missing = await runAgentTool({}, {}, "book_lab_visit", "{}");
  assert.equal(missing.ok, false);
});

test("the agent prompt carries Douala time and the never-a-dead-end rule", () => {
  const prompt = buildAgentPrompt(Date.parse("2030-01-07T07:00:00.000Z"));
  assert.match(prompt, /Monday 2030-01-07 08:00/);
  assert.match(prompt, /not in the catalog/);
  assert.match(prompt, /search_pharmacies/);
  assert.match(prompt, /Never pick a pharmacy for the patient/);
  assert.match(prompt, /book_doctor_visit/);
});
