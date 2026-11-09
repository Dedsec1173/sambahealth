import test from "node:test";
import assert from "node:assert/strict";

import {
  estimateCostUsd,
  estimateTokens,
  loadAiConfig,
  runCompanionAgent,
} from "./ai.mjs";

const PRICE = { inputCostPerMTok: 0.15, outputCostPerMTok: 0.6 };

test("cost is priced per million input and output tokens", () => {
  const cost = estimateCostUsd({ prompt_tokens: 1_000_000, completion_tokens: 1_000_000 }, PRICE);
  assert.equal(Number(cost.toFixed(4)), 0.75);
  assert.equal(estimateCostUsd({ prompt_tokens: 1000, completion_tokens: 500 }, PRICE).toFixed(6), "0.000450");
});

test("token estimates are conservative and never negative", () => {
  assert.equal(estimateTokens("12345678"), 2);
  assert.equal(estimateTokens(""), 0);
  assert.equal(estimateTokens(null), 0);
});

test("the daily cost ceiling is configurable and clamped", () => {
  assert.equal(loadAiConfig({}).dailyCostLimitUsd, 0.5);
  assert.equal(loadAiConfig({ AI_DAILY_COST_LIMIT_USD: "2.5" }).dailyCostLimitUsd, 2.5);
  assert.equal(loadAiConfig({ AI_DAILY_COST_LIMIT_USD: "-3" }).dailyCostLimitUsd, 0);
  assert.equal(loadAiConfig({ AI_DAILY_COST_LIMIT_USD: "99999" }).dailyCostLimitUsd, 1000);
  assert.equal(loadAiConfig({ AI_INPUT_COST_PER_MTOK: "1.2" }).inputCostPerMTok, 1.2);
  assert.equal(loadAiConfig({ AI_OUTPUT_COST_PER_MTOK: "4" }).outputCostPerMTok, 4);
});

test("the agent reports provider usage and a cost the server can cap", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content:
                "Your record lists amlodipine 5 mg. This is an explanation from your record, not a diagnosis, and it does not replace your clinician.",
            },
          },
        ],
        usage: { prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1500 },
      }),
    };
  };

  const result = await runCompanionAgent({
    context: { patient: { fullName: "Amina" }, medications: [], visits: [], labs: [] },
    prompt: "What medicine am I taking?",
    config: { apiKey: "test-key", fetchImpl, maxSteps: 1 },
  });

  assert.equal(calls.length, 1);
  assert.equal(result.usage.prompt_tokens, 1000);
  assert.equal(result.usage.completion_tokens, 500);
  assert.equal(Number(result.estimatedCostUsd.toFixed(6)), 0.00045);
});
