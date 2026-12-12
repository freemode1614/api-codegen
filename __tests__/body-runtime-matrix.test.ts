import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createContext, runInContext } from 'node:vm';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { codeGen } from '../src/openapi/index.js';

const spec = {
	openapi: '3.0.0',
	info: { title: 'Bodies', version: '1' },
	paths: {
		'/json': {
			post: {
				operationId: 'sendJson',
				requestBody: {
					required: true,
					content: {
						'application/json': {
							schema: {
								type: 'object',
								properties: { name: { type: 'string' } },
							},
						},
					},
				},
				responses: { '200': { description: 'ok' } },
			},
		},
		'/form': {
			post: {
				operationId: 'sendForm',
				requestBody: {
					required: true,
					content: {
						'application/x-www-form-urlencoded': {
							schema: {
								type: 'object',
								properties: { a: { type: 'string' } },
							},
						},
					},
				},
				responses: { '204': { description: 'ok' } },
			},
		},
		'/multipart': {
			post: {
				operationId: 'sendMultipart',
				requestBody: {
					required: true,
					content: {
						'multipart/form-data': {
							schema: {
								type: 'object',
								properties: {
									file: { type: 'string', format: 'binary' },
									note: { type: 'string' },
								},
							},
						},
					},
				},
				responses: { '204': { description: 'ok' } },
			},
		},
		'/binary': {
			post: {
				operationId: 'sendBinary',
				requestBody: {
					required: true,
					content: {
						'application/octet-stream': {
							schema: { type: 'string', format: 'binary' },
						},
					},
				},
				responses: { '204': { description: 'ok' } },
			},
		},
	},
};

type FetchCall = {
	url: string;
	init?: { body?: unknown; headers?: Record<string, string> };
};
type AxiosCall = {
	url: string;
	config?: { data?: unknown; headers?: Record<string, string> };
};
type Generated = Record<string, (...args: unknown[]) => Promise<unknown>>;

function loadFetchModule(code: string, calls: FetchCall[]): Generated {
	const js = ts.transpileModule(code, {
		compilerOptions: {
			module: ts.ModuleKind.CommonJS,
			target: ts.ScriptTarget.ES2022,
		},
	}).outputText;
	const exports: Record<string, unknown> = {};
	const fetchMock = async (url: string, init?: FetchCall['init']) => {
		calls.push({ url: String(url), init });
		return {
			ok: true,
			status: 200,
			json: async () => ({}),
			text: async () => '',
		};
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
			JSON,
			String,
			encodeURIComponent,
		})
	);
	return exports as Generated;
}

function loadAxiosModule(code: string, calls: AxiosCall[]): Generated {
	const js = ts.transpileModule(code, {
		compilerOptions: {
			module: ts.ModuleKind.CommonJS,
			target: ts.ScriptTarget.ES2022,
		},
	}).outputText;
	const exports: Record<string, unknown> = {};
	const axiosMock = async (url: string, config?: AxiosCall['config']) => {
		calls.push({ url: String(url), config });
		return { data: {}, status: 200 };
	};
	runInContext(
		js,
		createContext({
			exports,
			axios: axiosMock,
			AbortSignal,
			AbortController,
			URLSearchParams,
			FormData,
			Blob,
			JSON,
			String,
			encodeURIComponent,
		})
	);
	return exports as Generated;
}

const errorModes = [undefined, 'throw', 'result'] as const;

describe('request body runtime matrix', () => {
	const generated: Record<string, string> = {};

	beforeAll(async () => {
		const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-body-'));
		const specPath = path.join(tmpRoot, 'spec.json');
		await fs.writeFile(specPath, JSON.stringify(spec));
		for (const adaptor of ['fetch', 'axios'] as const) {
			for (const errorMode of errorModes) {
				const result = await codeGen({
					docURL: specPath,
					output: '',
					adaptor,
					errorMode,
					baseURL: 'https://x.test',
				});
				generated[`${adaptor}:${errorMode ?? 'default'}`] = result.code;
			}
		}
		await fs.rm(tmpRoot, { recursive: true, force: true });
	});

	for (const adaptor of ['fetch', 'axios'] as const) {
		for (const errorMode of errorModes) {
			const label = `${adaptor}:${errorMode ?? 'default'}`;

			it(`${adaptor}/${errorMode ?? 'default'}: sends JSON, form, multipart and binary bodies`, async () => {
				const code = generated[label];
				expect(code).toBeDefined();
				const calls: (FetchCall | AxiosCall)[] = [];
				const mod =
					adaptor === 'fetch'
						? loadFetchModule(code, calls as FetchCall[])
						: loadAxiosModule(code, calls as AxiosCall[]);

				const binary = new Blob(['bytes'], { type: 'application/octet-stream' });
				await mod.sendJsonUsingPost({ name: 'Rex' });
				await mod.sendFormUsingPost({ a: '1 2' });
				await mod.sendMultipartUsingPost({ file: binary, note: 'hello' });
				await mod.sendBinaryUsingPost(binary);

				expect(calls).toHaveLength(4);
				if (adaptor === 'fetch') {
					const [json, form, multipart, raw] = calls as FetchCall[];
					expect(json.init?.headers?.['Content-Type']).toBe(
						'application/json'
					);
					expect(json.init?.body).toBe(JSON.stringify({ name: 'Rex' }));
					expect(form.init?.body).toBeInstanceOf(URLSearchParams);
					expect((form.init?.body as URLSearchParams).toString()).toBe(
						'a=1+2'
					);
					expect(multipart.init?.body).toBeInstanceOf(FormData);
					const fd = multipart.init?.body as FormData;
					const file = fd.get('file') as Blob;
					expect(file).toBeInstanceOf(Blob);
					expect(await file.text()).toBe('bytes');
					expect(fd.get('note')).toBe('hello');
					expect(raw.init?.body).toBe(binary);
				} else {
					const [json, form, multipart, raw] = calls as AxiosCall[];
					expect(json.config?.headers?.['Content-Type']).toBe(
						'application/json'
					);
					expect(json.config?.data).toEqual({ name: 'Rex' });
					expect(form.config?.data).toBeInstanceOf(URLSearchParams);
					expect((form.config?.data as URLSearchParams).toString()).toBe(
						'a=1+2'
					);
					expect(multipart.config?.data).toBeInstanceOf(FormData);
					const fd = multipart.config?.data as FormData;
					const file = fd.get('file') as Blob;
					expect(file).toBeInstanceOf(Blob);
					expect(await file.text()).toBe('bytes');
					expect(fd.get('note')).toBe('hello');
					expect(raw.config?.data).toBe(binary);
				}
			});
		}
	}
});
