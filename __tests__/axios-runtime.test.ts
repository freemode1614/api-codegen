import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createContext, runInContext } from 'node:vm';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { codeGen } from '../src/openapi/index.js';

const spec = {
	openapi: '3.0.0',
	info: { title: 'Axios runtime', version: '1.0' },
	security: [{ Key: [] }],
	paths: {
		'/pets/{id}': {
			post: {
				operationId: 'createPet',
				parameters: [
					{
						name: 'id',
						in: 'path',
						required: true,
						schema: { type: 'string' },
					},
					{
						name: 'tags',
						in: 'query',
						schema: { type: 'array', items: { type: 'string' } },
					},
					{ name: 'session', in: 'cookie', schema: { type: 'string' } },
				],
				requestBody: {
					required: true,
					content: {
						'application/json': {
							schema: { $ref: '#/components/schemas/Pet' },
						},
					},
				},
				responses: {
					'200': {
						description: 'ok',
						content: {
							'application/json': {
								schema: { $ref: '#/components/schemas/Pet' },
							},
						},
					},
				},
			},
		},
	},
	components: {
		schemas: {
			Pet: { type: 'object', properties: { name: { type: 'string' } } },
		},
		securitySchemes: {
			Key: { type: 'apiKey', in: 'header', name: 'X-Key' },
		},
	},
};

type AxiosConfig = {
	method?: string;
	headers?: Record<string, string>;
	signal?: unknown;
	timeout?: number;
	data?: unknown;
};
type Call = { url: string; config: AxiosConfig };

type Generated = Record<string, (...args: unknown[]) => Promise<unknown>>;

function loadModule(code: string, calls: Call[]): Generated {
	const js = ts.transpileModule(code, {
		compilerOptions: {
			module: ts.ModuleKind.CommonJS,
			target: ts.ScriptTarget.ES2022,
		},
	}).outputText;
	const exports: Record<string, unknown> = {};
	const axiosMock = async (url: string, config: AxiosConfig = {}) => {
		calls.push({ url, config });
		return { data: { name: 'Rex' }, status: 200 };
	};
	runInContext(
		js,
		createContext({ exports, axios: axiosMock, URLSearchParams })
	);
	return exports as Generated;
}

describe('generated axios client at runtime', () => {
	let tmpRoot: string;
	let code: string;

	beforeEach(async () => {
		tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-axios-'));
		const specPath = path.join(tmpRoot, 'spec.json');
		await fs.writeFile(specPath, JSON.stringify(spec));
		const result = await codeGen({
			docURL: specPath,
			output: '',
			adaptor: 'axios',
		});
		code = result.code;
	});

	afterEach(async () => {
		await fs.rm(tmpRoot, { recursive: true, force: true });
	});

	it('encodes the path, query, cookie and auth header and returns the client result', async () => {
		const calls: Call[] = [];
		const mod = loadModule(code, calls);

		const result = await mod.createPetUsingPost(
			{ id: 'a/b', tags: ['x', 'y'], session: 's 1' },
			{ name: 'Rex' },
			{ Key: 'secret' }
		);

		expect(result).toEqual({ data: { name: 'Rex' }, status: 200 });
		expect(calls[0].url).toBe('/pets/a%2Fb?tags=x&tags=y');
		expect(calls[0].config.method).toBe('POST');
		expect(calls[0].config.headers?.['Content-Type']).toBe('application/json');
		expect(calls[0].config.headers?.Cookie).toBe('session=s%201');
		expect(calls[0].config.headers?.['X-Key']).toBe('secret');
		expect(calls[0].config.data).toEqual({ name: 'Rex' });
	});

	it('omits optional cookie, auth and query values when absent', async () => {
		const calls: Call[] = [];
		const mod = loadModule(code, calls);

		await mod.createPetUsingPost({ id: '1' }, {});

		expect(calls[0].url).toBe('/pets/1');
		expect(calls[0].config.headers?.Cookie).toBe('');
		expect(calls[0].config.headers?.['X-Key']).toBeUndefined();
		expect(calls[0].config.headers).not.toHaveProperty('X-Key');
	});

	it('forwards caller headers, signal and timeout', async () => {
		const calls: Call[] = [];
		const mod = loadModule(code, calls);
		const controller = new AbortController();

		await mod.createPetUsingPost({ id: '1' }, {}, undefined, {
			headers: { 'X-Key': 'override', 'X-Trace': 'abc' },
			signal: controller.signal,
			timeout: 2500,
		});

		expect(calls[0].config.headers?.['X-Key']).toBe('override');
		expect(calls[0].config.headers?.['X-Trace']).toBe('abc');
		expect(calls[0].config.signal).toBe(controller.signal);
		expect(calls[0].config.timeout).toBe(2500);
	});
});
