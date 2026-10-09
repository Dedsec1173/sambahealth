// Probe-only OpenAI-compatible mock (temporary, deleted after the run).
//
// Implements POST /chat/completions with a real tool-calling turn:
//   round 1 (no tool result yet)  -> ask for get_my_labs
//   round 2 (a role:"tool" entry) -> answer using the tool payload
// Every request is appended to AI_LOG so the harness can assert that the agent
// actually executed a tool and fed the result back to the model.
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";

const PORT = Number(process.env.AI_MOCK_PORT || 8124);
const LOG = process.env.AI_LOG || "";

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

const server = createServer(async (req, res) => {
  if (req.method !== "POST" || !req.url.startsWith("/v1/chat/completions")) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "not found" }));
    return;
  }
  const raw = await readBody(req);
  let payload = {};
  try {
    payload = JSON.parse(raw);
  } catch {
    payload = {};
  }
  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  const toolResult = messages.find((message) => message.role === "tool");
  const sawTools = Array.isArray(payload.tools) && payload.tools.length > 0;

  if (LOG) {
    appendFileSync(
      LOG,
      `${JSON.stringify({
        at: new Date().toISOString(),
        url: req.url,
        authorization: req.headers.authorization || null,
        model: payload.model || null,
        sawTools,
        messageRoles: messages.map((message) => message.role),
        toolResult: toolResult ? String(toolResult.content).slice(0, 400) : null,
      })}\n`,
    );
  }

  const wantsToolCall = sawTools && !toolResult;
  const body = wantsToolCall
    ? {
        id: "chatcmpl-probe-1",
        object: "chat.completion",
        model: payload.model || "probe-model",
        choices: [
          {
            index: 0,
            finish_reason: "tool_calls",
            message: {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "call_probe_1",
                  type: "function",
                  function: { name: "get_my_labs", arguments: "{}" },
                },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 120, completion_tokens: 20, total_tokens: 140 },
      }
    : {
        id: "chatcmpl-probe-2",
        object: "chat.completion",
        model: payload.model || "probe-model",
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: {
              role: "assistant",
              content:
                "Your last lab entry is the creatinine result on file (78 umol/L). " +
                "I can only explain what your record says. This is not a medical diagnosis.",
            },
          },
        ],
        usage: { prompt_tokens: 180, completion_tokens: 40, total_tokens: 220 },
      };

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
});

server.listen(PORT, "127.0.0.1", () => {
  process.stdout.write(`AI mock listening on http://127.0.0.1:${PORT}\n`);
});
