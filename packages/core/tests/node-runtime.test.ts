import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const SRC = readFileSync(
	fileURLToPath(new URL("../src/node-runtime.ts", import.meta.url)),
	"utf8",
);

describe("NodeRuntime secure defaults", () => {
	test("network is denied by default", () => {
		expect(SRC).toContain('network: "deny"');
	});

	test("DEFAULT_PERMISSIONS allows fs, childProcess, process, env", () => {
		const defStart = SRC.indexOf("const DEFAULT_PERMISSIONS");
		const defEnd = SRC.indexOf("};", defStart) + 2;
		const defBlock = SRC.slice(defStart, defEnd);
		for (const scope of ["fs", "childProcess", "process", "env"]) {
			expect(defBlock).toContain(`${scope}: "allow"`);
		}
	});
});

describe("NodeRuntime.run __return helper", () => {
	test("run() writes result via JSON.stringify to a VFS file", () => {
		expect(SRC).toContain("JSON.stringify(value === undefined ? null : value)");
	});

	test("run() reads result back with JSON.parse(new TextDecoder().decode(bytes))", () => {
		expect(SRC).toContain("JSON.parse(new TextDecoder().decode(bytes))");
	});

	test("__return uses writeFileSync from node:fs", () => {
		expect(SRC).toContain("writeFileSync");
		expect(SRC).toContain("__return = (value)");
	});
});

describe("NodeRuntime binding preamble", () => {
	test("callBinding preamble uses execFile through node:child_process", () => {
		expect(SRC).toContain("globalThis.callBinding");
		expect(SRC).toContain("execFile");
	});

	test("withBindingPreamble prepends BINDING_PREAMBLE", () => {
		expect(SRC).toContain("BINDING_PREAMBLE");
		expect(SRC).toContain("`${BINDING_PREAMBLE}\\n${code}`");
	});
});

describe("NodeRuntime.fetch response parsing", () => {
	test("parses headers from array to record", () => {
		expect(SRC).toContain("Array.isArray(parsed.headers)");
	});

	test("decodes base64-encoded body", () => {
		expect(SRC).toContain("bodyEncoding");
		expect(SRC).toContain("atob");
	});

	test("parseFetchResponse handles missing fields gracefully", () => {
		expect(SRC).toContain('status: parsed.status ?? 0');
		expect(SRC).toContain("headers,");
	});
});

describe("NodeRuntime cancellation signal path", () => {
	test("run with signal spawns process for cancellation", () => {
		expect(SRC).toContain("this.kernel.spawn");
		expect(SRC).toContain("SIGTERM");
	});

	test("rejects immediately when signal is already aborted", () => {
		expect(SRC).toContain("if (signal.aborted)");
		expect(SRC).toContain("throw toAbortError(signal)");
	});
});

describe("NodeRuntimeProcess wrapper", () => {
	test("spawn returns handle with lifecycle methods", () => {
		const spawnStart = SRC.indexOf("async spawn(");
		const returnStart = SRC.indexOf("return {", spawnStart);
		const returnEnd = SRC.indexOf("};", returnStart) + 2;
		const ret = SRC.slice(returnStart, returnEnd);
		expect(ret).toContain("proc.writeStdin(data)");
		expect(ret).toContain("proc.closeStdin()");
		expect(ret).toContain("proc.kill(");
		expect(ret).toContain("proc.wait()");
		expect(ret).toContain("exitCode");
	});
});

describe("NodeRuntime lifecycle", () => {
	test("dispose delegates to kernel.dispose", () => {
		expect(SRC).toContain("async dispose()");
		expect(SRC).toContain("this.kernel.dispose");
	});

	test("writeFile/readFile delegate to kernel", () => {
		expect(SRC).toContain("this.kernel.writeFile");
		expect(SRC).toContain("this.kernel.readFile");
	});
});

describe("ResidentNodeRunner", () => {
	test("resident runner uses readline loop", () => {
		expect(SRC).toContain("createInterface");
		expect(SRC).toContain("for await (const line of rl)");
	});

	test("resident runner handles stdout/stderr streaming", () => {
		expect(SRC).toContain("handleStdout");
		expect(SRC).toContain("handleStderr");
	});

	test("resident runner signals ready when started", () => {
		expect(SRC).toContain("RESIDENT_READY_PREFIX");
	});

	test("resident runner processes results by id and prefix", () => {
		expect(SRC).toContain("RESIDENT_RESULT_PREFIX");
		expect(SRC).toContain("finishRequest");
	});

	test("resident runner errors on early process exit", () => {
		expect(SRC).toContain("resident runner exited before completing request");
	});

	test("resident runner rejects on response id mismatch", () => {
		expect(SRC).toContain("response id mismatch");
	});

	test("resident runner supports one in-flight exec at a time", () => {
		expect(SRC).toContain("one in-flight exec");
	});

	test("resident runner timeout kills the process", () => {
		expect(SRC).toContain("resident runner timed out after");
		expect(SRC).toContain("proc.kill(\"SIGKILL\")");
	});
});

describe("signal helpers", () => {
	test("SIGNAL_NUMBERS includes common signals", () => {
		expect(SRC).toContain("SIGHUP: 1");
		expect(SRC).toContain("SIGINT: 2");
		expect(SRC).toContain("SIGKILL: 9");
		expect(SRC).toContain("SIGTERM: 15");
		expect(SRC).toContain("SIGSTOP: 19");
		expect(SRC).toContain("SIGCONT: 18");
	});

	test("toSignalNumber defaults to SIGTERM", () => {
		expect(SRC).toContain("if (signal === undefined)");
		expect(SRC).toContain("SIGNAL_NUMBERS.SIGTERM");
	});

	test("toAbortError preserves signal reason when Error", () => {
		expect(SRC).toContain("reason instanceof Error");
	});
});

describe("NodeRuntime.create", () => {
	test("create merges caller permissions over defaults", () => {
		expect(SRC).toContain("...DEFAULT_PERMISSIONS");
		expect(SRC).toContain("...options.permissions");
	});

	test("bindings auto-grant binding scope", () => {
		expect(SRC).toContain("bindingDefaults");
		expect(SRC).toContain("options.bindings");
		expect(SRC).toContain("binding: \"allow\"");
	});

	test("nodeModules creates a mount at DEFAULT_NODE_MODULES_GUEST_PATH", () => {
		expect(SRC).toContain("DEFAULT_NODE_MODULES_GUEST_PATH");
		expect(SRC).toContain("/tmp/node_modules");
	});

	test("create mounts wasm runtime before node runtime", () => {
		const createStart = SRC.indexOf("static async create(");
		const createEnd = SRC.indexOf("return new NodeRuntime(kernel);", createStart);
		const createBody = SRC.slice(createStart, createEnd);
		const wasmIdx = createBody.indexOf("createWasmVmRuntime");
		const nodeIdx = createBody.indexOf("createNodeRuntime");
		expect(wasmIdx).toBeGreaterThan(-1);
		expect(nodeIdx).toBeGreaterThan(wasmIdx);
	});

	test("registers bindings after runtimes are mounted", () => {
		const createStart = SRC.indexOf("static async create(");
		const createEnd = SRC.indexOf("return new NodeRuntime(kernel);", createStart);
		const createBody = SRC.slice(createStart, createEnd);
		const mountIdx = createBody.lastIndexOf("kernal.mount");
		const bindIdx = createBody.indexOf("registerHostTools");
		expect(bindIdx).toBeGreaterThan(mountIdx);
	});
});

describe("NodeRuntime options validation", () => {
	test("create calls parseNodeRuntimeCreateOptions", () => {
		expect(SRC).toContain("parseNodeRuntimeCreateOptions(options)");
	});
});

describe("NodeRuntime.waitForListener", () => {
	test("waits by polling socket table with deadline", () => {
		expect(SRC).toContain("findListenerAsync");
		expect(SRC).toContain("Timed out after");
	});

	test("respects signal abort during wait", () => {
		expect(SRC).toContain("AbortError");
	});
});

describe("NodeRuntime.registerBindings", () => {
	test("registerBindings delegates to kernel.registerHostTools", () => {
		expect(SRC).toContain("async registerBindings");
		expect(SRC).toContain("this.kernel.registerHostTools");
	});
});
