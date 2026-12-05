import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createContext, runInContext } from 'node:vm';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { codeGen } from '../src/openapi/index.js';

type Call = { url: string; init?: { body?: unknown } };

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
		return { ok: true, status: 200, json: async () => ({}) };
	};
	runInContext(
		js,
		createContext({
			exports,
			fetch: fetchMock,
			AbortSignal,
			AbortController,
			URLSearchParams,
			FormData,
			Blob,
			encodeURIComponent,
		})
	);
	return exports as Record<string, (arg?: unknown) => Promise<unknown>>;
}

const fn = (
	mod: Record<string, (arg?: unknown) => Promise<unknown>>,
	start: string
) => {
	const name = Object.keys(mod).find((key) => key.startsWith(start));
	if (!name) throw new Error(`missing generated function ${start}*`);
	return mod[name];
};

/** Generated serialization, exercised at runtime rather than by string match. */
describe('generated request serialization', () => {
	let tmpRoot: string;

	beforeEach(async () => {
		tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-serialize-'));
	});

	afterEach(async () => {
		await fs.rm(tmpRoot, { recursive: true, force: true });
	});

	async function generate(): Promise<string> {
		const spec = {
			openapi: '3.0.0',
			info: { title: 'Serialization', version: '1' },
			paths: {
				'/search': {
					get: {
						operationId: 'search',
						parameters: [
							{
								name: 'filter',
								in: 'query',
								required: true,
								style: 'deepObject',
								explode: true,
								schema: {
									type: 'object',
									properties: {
										name: { type: 'string' },
										nested: {
											type: 'object',
											properties: { id: { type: 'integer' } },
										},
										tags: { type: 'array', items: { type: 'string' } },
									},
								},
							},
						],
						responses: { '200': { description: 'ok' } },
					},
				},
				'/form': {
					post: {
						operationId: 'submitForm',
						requestBody: {
							content: {
								'application/x-www-form-urlencoded': {
									schema: {
										type: 'object',
										required: ['tags'],
										properties: {
											tags: { type: 'array', items: { type: 'string' } },
											meta: { type: 'object' },
											active: { type: 'boolean' },
											note: { type: 'string' },
										},
									},
								},
							},
						},
						responses: { '200': { description: 'ok' } },
					},
				},
				'/upload': {
					post: {
						operationId: 'upload',
						requestBody: {
							content: {
								'multipart/form-data': {
									schema: {
										type: 'object',
										required: ['name'],
										properties: {
											name: { type: 'string' },
											note: { type: 'string' },
											file: { type: 'string', format: 'binary' },
										},
									},
								},
							},
						},
						responses: { '200': { description: 'ok' } },
					},
				},
			},
		};
		const file = path.join(tmpRoot, 'spec.json');
		await fs.writeFile(file, JSON.stringify(spec));
		const { code } = await codeGen({ docURL: file, output: '' });
		return code;
	}

	it('serializes deepObject values, arrays, and skips nullish entries', async () => {
		const calls: Call[] = [];
		const mod = loadModule(await generate(), calls);

		await fn(
			mod,
			'search'
		)({
			filter: {
				name: 'a b',
				nested: { id: 7 },
				tags: ['x', 'y'],
				skip: undefined,
				nil: null,
			},
		});

		const params = new URL(calls[0].url, 'http://localhost').searchParams;
		expect(params.get('filter[name]')).toBe('a b');
		expect(params.get('filter[nested][id]')).toBe('7');
		expect(params.get('filter[tags][0]')).toBe('x');
		expect(params.get('filter[tags][1]')).toBe('y');
		expect(params.get('filter[skip]')).toBeNull();
		expect(params.get('filter[nil]')).toBeNull();
	});

	it('serializes urlencoded arrays, objects, booleans, and omits missing fields', async () => {
		const calls: Call[] = [];
		const mod = loadModule(await generate(), calls);

		await fn(
			mod,
			'submitForm'
		)({
			tags: ['a', 'b'],
			meta: { x: 1 },
			active: true,
		});

		const body = calls[0].init?.body as URLSearchParams;
		expect(body.getAll('tags')).toEqual(['a', 'b']);
		expect(body.get('meta')).toBe('{"x":1}');
		expect(body.get('active')).toBe('true');
		expect(body.has('note')).toBe(false);
	});

	it('omits undefined multipart fields instead of sending "undefined"', async () => {
		const calls: Call[] = [];
		const mod = loadModule(await generate(), calls);

		await fn(mod, 'upload')({ name: 'pet' });

		const body = calls[0].init?.body as FormData;
		expect(body.get('name')).toBe('pet');
		expect(body.has('note')).toBe(false);
		expect(body.has('file')).toBe(false);
	});
});
