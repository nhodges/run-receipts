import { execFile } from "node:child_process";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { createServer } from "node:http";
import { promisify } from "node:util";

const exec = promisify(execFile);
const port = Number(process.env.REAL_RUN_MODEL_PORT ?? 11435);
const cliModel = "claude-fable-5-2";
const model = "claude-fable-5.2";
const token = process.env.REAL_RUN_MODEL_TOKEN;
if (!/^[0-9a-f]{64}$/.test(token ?? "")) throw new Error("Set a fresh REAL_RUN_MODEL_TOKEN");
const authorization = Buffer.from(`Bearer ${token}`);
const home = process.env.HOME;
const cli = process.env.REAL_RUN_CLI ?? join(home, ".local/bin/claude-personal");
const runtime = process.env.REAL_RUN_CLI_RUNTIME ?? join(home, ".local/bin/claude");
const profileName = process.env.REAL_RUN_CLI_PROFILE ?? ".claude-personal";
if (!isAbsolute(cli) || !isAbsolute(runtime) || !/^\.[a-zA-Z0-9_-]+$/.test(profileName)) {
  throw new Error("Use absolute CLI paths and a profile directory name under HOME");
}
const profile = realpathSync(join(home, profileName));
const systemPrompt =
  'Act as the assistant in the supplied chat. Follow its instructions and use its tool definitions. ' +
  'Return only a JSON object of the form {"text":"", "tool_calls":[{"name":"tool_name","arguments":{}}]}. ' +
  'To request actions, include tool calls with arguments matching their schemas. ' +
  'Use an empty tool_calls array when you have finished. The caller executes all requested tools.';

async function complete({ messages, tools }) {
  const prompt = JSON.stringify({ messages, tools });
  // The trusted CLI needs its own sign-in profile and network access.
  const child = exec("/usr/bin/bwrap", [
    "--unshare-all", "--share-net", "--die-with-parent", "--clearenv",
    "--ro-bind", "/usr", "/usr", "--symlink", "usr/bin", "/bin",
    "--symlink", "usr/lib", "/lib", "--symlink", "usr/lib64", "/lib64",
    "--dev", "/dev", "--proc", "/proc", "--tmpfs", "/tmp",
    "--ro-bind", "/etc/resolv.conf", "/etc/resolv.conf",
    "--ro-bind", "/etc/ssl/certs", "/etc/ssl/certs",
    "--ro-bind", realpathSync(cli), "/run/real-run/cli",
    "--ro-bind", realpathSync(runtime), "/run/real-run/claude",
    "--ro-bind", profile, `/home/cli/${profileName}`,
    "--setenv", "HOME", "/home/cli", "--setenv", "PATH", "/run/real-run:/usr/bin",
    "--setenv", "CLAUDE_CONFIG_DIR", `/home/cli/${profileName}`,
    "--chdir", "/tmp", "/run/real-run/cli", "-p", "--model", cliModel,
    "--tools", "", "--restricted", "--safe-mode", "--strict-mcp-config",
    "--mcp-config", '{"mcpServers":{}}', "--no-session-persistence",
    "--output-format", "json", "--system-prompt", systemPrompt,
  ], { env: {}, timeout: 180_000, maxBuffer: 2 * 1024 * 1024 });
  child.child.stdin.on("error", () => {});
  child.child.stdin.end(prompt);
  const { stdout } = await child;
  const result = JSON.parse(stdout);
  if (result.is_error || !result.modelUsage?.[cliModel]) throw new Error("Unexpected CLI result");
  const answer = JSON.parse(result.result);
  if (typeof answer.text !== "string" || !Array.isArray(answer.tool_calls)) {
    throw new Error("Invalid completion format");
  }
  const toolCalls = answer.tool_calls.map((call) => {
    if (!tools?.some((tool) => tool.function.name === call.name) ||
        !call.arguments || typeof call.arguments !== "object" || Array.isArray(call.arguments)) {
      throw new Error("Invalid tool call");
    }
    return {
      id: `call_${randomUUID()}`, type: "function",
      function: { name: call.name, arguments: JSON.stringify(call.arguments) },
    };
  });
  const counts = result.usage;
  const input = counts?.input_tokens;
  const output = counts?.output_tokens;
  const cached = counts?.cache_read_input_tokens ?? 0;
  const written = counts?.cache_creation_input_tokens ?? 0;
  const usage = Number.isInteger(input) && Number.isInteger(output) ? {
    prompt_tokens: input + cached + written,
    completion_tokens: output,
    total_tokens: input + cached + written + output,
    prompt_tokens_details: { cached_tokens: cached },
  } : undefined;

  console.log(JSON.stringify({
    model, cliDurationMs: result.duration_ms,
    usage: usage ?? "unavailable",
    estimatedInput: usage ? undefined : Math.ceil(Buffer.byteLength(systemPrompt + prompt) / 4),
    estimatedOutput: usage ? undefined : Math.ceil(Buffer.byteLength(result.result) / 4),
  }));
  return { content: answer.text || null, toolCalls, usage };
}

createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/v1/chat/completions") {
    res.writeHead(404).end();
    return;
  }
  const provided = Buffer.from(req.headers.authorization ?? "");
  if (provided.length !== authorization.length || !timingSafeEqual(provided, authorization)) {
    res.writeHead(401).end();
    return;
  }
  if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
    res.writeHead(415).end();
    return;
  }
  try {
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 2_000_000) throw new Error("Request too large");
    }
    const request = JSON.parse(body);
    const { content, toolCalls, usage } = await complete(request);
    const base = { id: `chatcmpl-${randomUUID()}`, created: Math.floor(Date.now() / 1000), model };
    const finish_reason = toolCalls.length ? "tool_calls" : "stop";
    if (request.stream) {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      const send = (choices, counts) => res.write(
        `data: ${JSON.stringify({ ...base, object: "chat.completion.chunk", choices, usage: counts })}\n\n`,
      );
      const delta = { role: "assistant" };
      if (content) delta.content = content;
      if (toolCalls.length) delta.tool_calls = toolCalls.map((call, index) => ({ index, ...call }));
      send([{ index: 0, delta, finish_reason: null }]);
      send([{ index: 0, delta: {}, finish_reason }]);
      if (usage && request.stream_options?.include_usage) send([], usage);
      res.end("data: [DONE]\n\n");
      return;
    }
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
      ...base, object: "chat.completion", usage,
      choices: [{
        index: 0, finish_reason,
        message: { role: "assistant", content, tool_calls: toolCalls.length ? toolCalls : undefined },
      }],
    }));
  } catch (error) {
    // Neither prompts, CLI output, nor child-process arguments belong in logs.
    console.error("Completion failed", error.name, error.code ?? "", error.killed ? "terminated" : "");
    res.writeHead(502, { "content-type": "application/json" })
      .end(JSON.stringify({ error: { message: "Personal CLI completion failed" } }));
  }
}).listen(port, "127.0.0.1", () => console.log(`Adapter listening on 127.0.0.1:${port}`));
