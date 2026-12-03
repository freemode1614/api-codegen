import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createContext, runInContext } from 'node:vm';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { codeGen } from '../src/openapi/index.js';

const spec = {
	openapi: '3.0.0',
	info: { title: 'Request control', version: '1.0' },
	paths: {
		'/items': {
			get: {
				operationId: 'listItems',
				parameters: [
					{
						name: 'X-Token',
						in: 'header',
						required: true,
						schema: { type: 'string' },
					},
				],
				responses: {
					'200': {
						description: 'ok',
						content: {
							'application/json': { schema: { type: 'array' } },
						},
					},
				},
			},
		},
	},
};

type Call = {
	url: string;
	init?: { headers?: Record<string, string>; signal?: unknown };
};

function loadModule(code: string, calls: Call[]) {
	const js = ts.transpileModule(code, {
		compilerOptions: {
			module: ts.ModuleKind.CommonJS,
			target: ts.ScriptTarget.ES2022,
		},
	}).outputText;
	const exports: Record<string, unknown> = {};
	const fetchMock = async (url: string, init?: Call['init']) => {
		calls.push({ url: String(url), init });
		return { ok: true, status: 200, json: async () => [] };
	};
	runInContext(
		js,
		createContext({
			exports,
			fetch: fetchMock,
			AbortSignal,
			AbortController,
			URLSearchParams,
		})
	);
	return exports as Record<string, (...args: unknown[]) => Promise<unknown>>;
}

describe('request control', () => {
	let tmpRoot: string;

	beforeEach(async () => {
		tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-request-'));
	});

	afterEach(async () => {
		await fs.rm(tmpRoot, { recursive: true, force: true });
	});

	async function generate(
		adaptor: 'fetch' | 'axios' = 'fetch'
	): Promise<string> {
		const file = path.join(tmpRoot, 'spec.json');
		await fs.writeFile(file, JSON.stringify(spec));
		const { code } = await codeGen({ docURL: file, output: '', adaptor });
		return code;
	}

	it('emits RequestOptions and a trailing options argument', async () => {
		const code = await generate();

		expect(code).toContain('export type RequestOptions = {');
		expect(code).toContain('signal?: AbortSignal');
		expect(code).toContain('headers?: Record<string, string>');
		expect(code).toContain('timeout?: number');
		expect(code).toContain('options?: RequestOptions');
		expect(code).toContain('signal: options?.signal');
		expect(code).toContain('AbortSignal.timeout(options?.timeout)');
	});

	it('merges caller headers over generated ones and forwards the signal', async () => {
		const code = await generate();
		const calls: Call[] = [];
		const mod = loadModule(code, calls);
		const controller = new AbortController();
		const signal = controller.signal;

		await mod.listItemsUsingGet(
			{ XToken: 'generated' },
			{ signal, headers: { 'X-Token': 'override', 'X-Extra': '1' } }
		);

		expect(calls[0].init?.headers).toEqual({
			'X-Token': 'override',
			'X-Extra': '1',
		});
		expect(calls[0].init?.signal).toBe(signal);
	});

	it('combines caller signal and timeout when both are set', async () => {
		const code = await generate();
		const calls: Call[] = [];
		const mod = loadModule(code, calls);
		const controller = new AbortController();

		await mod.listItemsUsingGet(
			{ XToken: 't' },
			{ signal: controller.signal, timeout: 5000 }
		);

		expect(calls[0].init?.signal).toBeInstanceOf(AbortSignal);
		expect(calls[0].init?.signal).not.toBe(controller.signal);
	});

	it('maps signal and timeout onto axios config', async () => {
		const code = await generate('axios');
		expect(code).toContain('signal: options?.signal');
		expect(code).toContain('timeout: options?.timeout');
	});
});
