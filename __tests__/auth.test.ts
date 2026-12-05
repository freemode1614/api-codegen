import { exec as execCb } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { createContext, runInContext } from 'node:vm';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { codeGen } from '../src/openapi/index.js';

const exec = promisify(execCb);

const petSchema = {
	type: 'object',
	properties: { name: { type: 'string' } },
};

const v3spec = {
	openapi: '3.0.0',
	info: { title: 'Auth', version: '1.0' },
	security: [{ BearerAuth: [] }],
	paths: {
		'/pets': {
			get: {
				operationId: 'listPets',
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
		'/secure': {
			get: {
				operationId: 'getSecure',
				security: [{ ApiKeyAuth: [] }],
				responses: { '200': { description: 'ok' } },
			},
		},
		'/open': {
			get: {
				operationId: 'getOpen',
				security: [],
				responses: { '200': { description: 'ok' } },
			},
		},
		'/basic': {
			get: {
				operationId: 'getBasic',
				security: [{ BasicAuth: [] }],
				responses: { '200': { description: 'ok' } },
			},
		},
		'/query': {
			get: {
				operationId: 'getQuery',
				security: [{ QueryKey: [] }],
				responses: { '200': { description: 'ok' } },
			},
		},
		'/cookie': {
			get: {
				operationId: 'getCookie',
				security: [{ CookieAuth: [] }],
				responses: { '200': { description: 'ok' } },
			},
		},
	},
	components: {
		schemas: { Pet: petSchema },
		securitySchemes: {
			BearerAuth: { type: 'http', scheme: 'bearer' },
			BasicAuth: { type: 'http', scheme: 'basic' },
			ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
			QueryKey: { type: 'apiKey', in: 'query', name: 'key' },
			CookieAuth: { type: 'apiKey', in: 'cookie', name: 'session' },
		},
	},
};

async function generate(spec: unknown): Promise<string> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-auth-'));
	const specPath = path.join(dir, 'spec.json');
	await fs.writeFile(specPath, JSON.stringify(spec));
	const { code } = await codeGen({ docURL: specPath, output: '' });
	await fs.rm(dir, { recursive: true, force: true });
	return code;
}

type Call = { url: string; init?: { headers?: Record<string, string> } };

function loadModule(
	code: string,
	calls: Call[]
): Record<string, (...args: unknown[]) => Promise<unknown>> {
	const js = ts.transpileModule(code, {
		compilerOptions: {
			module: ts.ModuleKind.CommonJS,
			target: ts.ScriptTarget.ES2022,
		},
	}).outputText;
	const exports: Record<string, unknown> = {};
	const fetchMock = async (url: string, init?: Call['init']) => {
		calls.push({ url: String(url), init });
		return {
			ok: true,
			status: 200,
			json: async () => ({ name: 'Rex' }),
			text: async () => '',
		};
	};
	runInContext(
		js,
		createContext({
			exports,
			fetch: fetchMock,
			URLSearchParams,
			btoa: (value: string) => Buffer.from(value).toString('base64'),
		})
	);
	return exports as Record<string, (...args: unknown[]) => Promise<unknown>>;
}

describe('security schemes', () => {
	it('emits a single AuthOptions type and only adds auth where required', async () => {
		const code = await generate(v3spec);

		expect(code.match(/export type AuthOptions/g)).toHaveLength(1);
		expect(code).toContain('[scheme: string]');
		expect(code).toContain('username: string');
		expect(code).toContain('password: string');
		expect(code).toMatch(/listPetsUsingGet\(\s*auth\?: AuthOptions/);
		expect(code).toContain('options?: RequestOptions');
		expect(code).toMatch(/getOpenUsingGet\(\s*options\?: RequestOptions/);
	});

	it('injects header, query and cookie api keys plus bearer and basic auth', async () => {
		const code = await generate(v3spec);

		expect(code).toContain('auth?.["BearerAuth"]');
		expect(code).toContain('Bearer ${String(');
		expect(code).toContain('X-API-Key');
		expect(code).toContain('q.append("key", String(auth?.["QueryKey"]))');
		expect(code).toContain(
			'session=${encodeURIComponent(String(auth?.["CookieAuth"]))}'
		);
		expect(code).toContain('btoa(');
		expect(code).toContain('.username');
		expect(code).toContain('.password');
	});

	it('sends credentials at runtime', async () => {
		const code = await generate(v3spec);
		const calls: Call[] = [];
		const mod = loadModule(code, calls);

		await mod.listPetsUsingGet({ BearerAuth: 'tok' });
		expect(calls[0].init?.headers?.Authorization).toBe('Bearer tok');

		await mod.getSecureUsingGet({ ApiKeyAuth: 'secret' });
		expect(calls[1].init?.headers?.['X-API-Key']).toBe('secret');

		await mod.getQueryUsingGet({ QueryKey: 'q1' });
		expect(calls[2].url).toContain('?key=q1');

		await mod.getCookieUsingGet({ CookieAuth: 'abc' });
		expect(calls[3].init?.headers?.Cookie).toBe('session=abc');

		await mod.getBasicUsingGet({ BasicAuth: { username: 'u', password: 'p' } });
		expect(calls[4].init?.headers?.Authorization).toBe('Basic dTpw');

		await mod.listPetsUsingGet();
		expect(calls[5].init?.headers?.Authorization).toBeUndefined();
	});

	it('generates type-checking code', async () => {
		const code = await generate(v3spec);
		const file = path.join(os.tmpdir(), `apicodegen-auth-${process.pid}.ts`);
		await fs.writeFile(file, code);
		try {
			const { stderr } = await exec(`./node_modules/.bin/tsc ${file} --noEmit`);
			expect(stderr).toBeFalsy();
		} finally {
			await fs.rm(file, { force: true });
		}
	});

	it('avoids colliding with a schema named AuthOptions', async () => {
		const code = await generate({
			...v3spec,
			components: {
				...v3spec.components,
				schemas: { ...v3spec.components.schemas, AuthOptions: petSchema },
			},
		});
		expect(code).toContain('export type AuthOptions2 =');
		expect(code).toContain('auth?: AuthOptions2');
	});

	it('reads Swagger 2.0 securityDefinitions', async () => {
		const v2spec = {
			swagger: '2.0',
			info: { title: 'Auth', version: '1.0' },
			security: [{ api_key: [] }],
			paths: {
				'/pets': {
					get: {
						operationId: 'listPets',
						responses: { '200': { description: 'ok' } },
					},
				},
			},
			securityDefinitions: {
				api_key: { type: 'apiKey', in: 'header', name: 'X-Key' },
			},
		};

		const code = await generate(v2spec);
		expect(code).toContain('X-Key');
		expect(code).toContain('auth?.["api_key"]');
		expect(code).toMatch(/listPetsUsingGet\(\s*auth\?: AuthOptions/);
		expect(code).toContain('options?: RequestOptions');
	});

	it('renames auth, request options, and options on collision', async () => {
		const code = await generate({
			...v3spec,
			paths: {
				'/collide': {
					get: {
						operationId: 'collide',
						parameters: [
							{ name: 'auth', in: 'query', schema: { type: 'string' } },
							{ name: 'options', in: 'query', schema: { type: 'string' } },
						],
						responses: { '200': { description: 'ok' } },
					},
				},
			},
			components: {
				...v3spec.components,
				schemas: { ...v3spec.components.schemas, RequestOptions: petSchema },
			},
		});

		expect(code).toContain('export type RequestOptions2 =');
		expect(code).toContain('auth2?: AuthOptions');
		expect(code).toContain('options2?: RequestOptions2');
	});
});
