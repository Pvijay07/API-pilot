import { ipcMain } from "electron";
import vm from "node:vm";
import { randomUUID } from "node:crypto";
import type { AssertionResult, ConsoleLogEntry, ScriptExecutionInput, ScriptExecutionOutput } from "../../../packages/request-core/types";
import { assertTrustedAppFrame } from "./ipc-security";

function createExpect(actual: unknown) {
  const assert = (cond: boolean, msg: string) => {
    if (!cond) throw new Error(msg);
  };
  const chain = {
    equal: (expected: unknown) => assert(actual === expected, `Expected ${JSON.stringify(actual)} to equal ${JSON.stringify(expected)}`),
    eql: (expected: unknown) => assert(JSON.stringify(actual) === JSON.stringify(expected), `Expected ${JSON.stringify(actual)} to deep-equal ${JSON.stringify(expected)}`),
    include: (expected: unknown) => {
      const ok = typeof actual === "string" ? actual.includes(String(expected)) : Array.isArray(actual) ? actual.includes(expected) : false;
      assert(ok, `Expected ${JSON.stringify(actual)} to include ${JSON.stringify(expected)}`);
    },
    property: (name: string) => assert(Boolean(actual && typeof actual === "object" && name in (actual as object)), `Expected object to have property "${name}"`),
    above: (n: number) => assert(typeof actual === "number" && actual > n, `Expected ${String(actual)} to be above ${n}`),
    below: (n: number) => assert(typeof actual === "number" && actual < n, `Expected ${String(actual)} to be below ${n}`),
    oneOf: (list: unknown[]) => assert(Array.isArray(list) && list.includes(actual), `Expected ${JSON.stringify(actual)} to be one of ${JSON.stringify(list)}`),
    a: (typeName: string) => {
      const actualType = Array.isArray(actual) ? "array" : actual === null ? "null" : typeof actual;
      assert(actualType === typeName.toLowerCase(), `Expected type ${typeName}, received ${actualType}`);
    },
  };
  return {
    to: {
      ...chain,
      be: {
        ...chain,
        true: () => assert(actual === true, `Expected true, received ${JSON.stringify(actual)}`),
        false: () => assert(actual === false, `Expected false, received ${JSON.stringify(actual)}`),
        null: () => assert(actual === null, `Expected null, received ${JSON.stringify(actual)}`),
        undefined: () => assert(actual === undefined, `Expected undefined, received ${JSON.stringify(actual)}`),
      },
      have: {
        ...chain,
        status: (code: number) => {
          const status = actual && typeof actual === "object" && "code" in actual ? (actual as { code: unknown }).code : actual;
          assert(status === code, `Expected status ${code}, received ${String(status)}`);
        },
        lengthOf: (len: number) => {
          const actualLen = (actual as { length?: number })?.length;
          assert(actualLen === len, `Expected length ${len}, received ${String(actualLen)}`);
        },
      },
      not: {
        equal: (expected: unknown) => assert(actual !== expected, `Expected ${JSON.stringify(actual)} not to equal ${JSON.stringify(expected)}`),
        include: (expected: unknown) => {
          const ok = typeof actual === "string" ? !actual.includes(String(expected)) : Array.isArray(actual) ? !actual.includes(expected) : true;
          assert(ok, `Expected ${JSON.stringify(actual)} not to include ${JSON.stringify(expected)}`);
        },
      },
    },
  };
}

export function executeSandboxedScript(input: ScriptExecutionInput): ScriptExecutionOutput {
  const environmentUpdates: Record<string, string | null> = {};
  const collectionUpdates: Record<string, string | null> = {};
  const globalUpdates: Record<string, string | null> = {};
  const assertions: AssertionResult[] = [];
  const consoleLogs: ConsoleLogEntry[] = [];

  const env = { ...input.environment };
  const col = { ...input.collectionVariables };
  const glob = { ...input.globalVariables };
  const req = {
    method: input.request.method,
    url: input.request.url,
    headers: input.request.headers.map((h) => ({ ...h })),
    queryParams: input.request.queryParams.map((p) => ({ ...p })),
    body: input.request.body,
    bodyType: input.request.bodyType,
  };

  const log = (level: ConsoleLogEntry["level"], args: unknown[]) => {
    const message = args
      .map((a) => {
        if (typeof a === "string") return a;
        try { return JSON.stringify(a); } catch { return String(a); }
      })
      .join(" ")
      .slice(0, 4000);
    consoleLogs.push({
      id: randomUUID(),
      level,
      message,
      timestamp: new Date().toISOString(),
      source: input.phase === "pre" ? "pre_script" : "post_script",
    });
  };

  const makeScope = (store: Record<string, string>, updates: Record<string, string | null>) => ({
    get: (key: string) => store[key],
    set: (key: string, value: unknown) => {
      const k = String(key);
      const v = String(value ?? "");
      store[k] = v;
      updates[k] = v;
    },
    unset: (key: string) => {
      const k = String(key);
      delete store[k];
      updates[k] = null;
    },
    toObject: () => ({ ...store }),
  });

  const pm = {
    environment: makeScope(env, environmentUpdates),
    collectionVariables: makeScope(col, collectionUpdates),
    globals: makeScope(glob, globalUpdates),
    variables: {
      get: (key: string) => env[key] ?? col[key] ?? glob[key],
      set: (key: string, value: unknown) => {
        const k = String(key);
        const v = String(value ?? "");
        env[k] = v;
        environmentUpdates[k] = v;
      },
    },
    request: {
      get method() { return req.method; },
      get url() { return req.url; },
      set url(v: string) { req.url = String(v); },
      headers: {
        get: (name: string) => req.headers.find((h) => h.key.toLowerCase() === name.toLowerCase())?.value,
        add: (header: { key: string; value: string }) => {
          req.headers.push({ id: randomUUID(), key: String(header.key), value: String(header.value), enabled: true });
        },
        upsert: (header: { key: string; value: string }) => {
          const idx = req.headers.findIndex((h) => h.key.toLowerCase() === String(header.key).toLowerCase());
          if (idx >= 0) req.headers[idx] = { ...req.headers[idx], value: String(header.value), enabled: true };
          else req.headers.push({ id: randomUUID(), key: String(header.key), value: String(header.value), enabled: true });
        },
        remove: (name: string) => {
          req.headers = req.headers.filter((h) => h.key.toLowerCase() !== name.toLowerCase());
        },
      },
      body: {
        get raw() { return req.body; },
        set raw(v: string) { req.body = String(v); },
      },
    },
    response: input.response
      ? {
          code: input.response.status,
          status: input.response.statusText,
          responseTime: input.response.durationMs,
          responseSize: input.response.sizeBytes,
          headers: {
            get: (name: string) => {
              const found = Object.entries(input.response!.headers).find(([k]) => k.toLowerCase() === name.toLowerCase());
              return found?.[1];
            },
            all: () => ({ ...input.response!.headers }),
          },
          text: () => input.response!.body,
          json: () => JSON.parse(input.response!.body),
          to: {
            have: {
              status: (code: number) => {
                if (input.response!.status !== code) {
                  throw new Error(`Expected status ${code}, got ${input.response!.status}`);
                }
              },
            },
          },
        }
      : undefined,
    test: (name: string, fn: () => void) => {
      try {
        fn();
        assertions.push({ id: randomUUID(), name: String(name), passed: true, message: "Passed" });
      } catch (err) {
        assertions.push({
          id: randomUUID(),
          name: String(name),
          passed: false,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    },
    expect: createExpect,
  };

  const sandbox = Object.create(null);
  sandbox.pm = pm;
  sandbox.pilot = pm;
  sandbox.console = {
    log: (...args: unknown[]) => log("log", args),
    info: (...args: unknown[]) => log("info", args),
    warn: (...args: unknown[]) => log("warn", args),
    error: (...args: unknown[]) => log("error", args),
  };
  sandbox.JSON = JSON;
  sandbox.Math = Math;
  sandbox.Date = Date;
  sandbox.URL = URL;
  sandbox.URLSearchParams = URLSearchParams;
  sandbox.Object = Object;
  sandbox.Array = Array;
  sandbox.String = String;
  sandbox.Number = Number;
  sandbox.Boolean = Boolean;
  sandbox.RegExp = RegExp;
  sandbox.Error = Error;
  sandbox.parseInt = parseInt;
  sandbox.parseFloat = parseFloat;
  sandbox.encodeURIComponent = encodeURIComponent;
  sandbox.decodeURIComponent = decodeURIComponent;

  let error: string | undefined;
  try {
    const context = vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: false } });
    const script = new vm.Script(input.script, { filename: `${input.phase}-script.js` });
    script.runInContext(context, { timeout: Math.max(100, Math.min(input.timeoutMs ?? 3000, 10_000)) });
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
    log("error", [error]);
  }

  return {
    request: req,
    environmentUpdates,
    collectionUpdates,
    globalUpdates,
    assertions,
    consoleLogs,
    ...(error ? { error } : {}),
  };
}

export function registerScriptRunnerHandlers() {
  ipcMain.handle("script:run", async (event, input: ScriptExecutionInput) => {
    assertTrustedAppFrame(event);
    if (!input || typeof input.script !== "string" || input.script.length > 200_000) {
      throw new Error("Script is invalid or exceeds 200 KB.");
    }
    return executeSandboxedScript(input);
  });
}
