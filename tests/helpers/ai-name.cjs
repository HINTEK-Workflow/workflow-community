/* eslint-disable @typescript-eslint/no-require-imports -- The assistant's name for the browser tests: the operator's own when the extension is there (ee/present.ts), otherwise the neutral name (lib/ai/assistant-name.ts). */
const { existsSync, readFileSync } = require("node:fs");
const { join } = require("node:path");

const root = join(__dirname, "..", "..");
const own = existsSync(join(root, "ee", "present.ts")) ? /ASSISTANT_NAME: string \| null = "([^"]+)"/.exec(readFileSync(join(root, "ee", "present.ts"), "utf8"))?.[1] : null;
const neutral = /NEUTRAL_AI_NAME = "([^"]+)"/.exec(readFileSync(join(root, "lib", "ai", "assistant-name.ts"), "utf8"))?.[1];
if (!neutral) throw new Error("The assistant's neutral name was not found in lib/ai/assistant-name.ts.");

module.exports = { AI_NAME: own ?? neutral };
