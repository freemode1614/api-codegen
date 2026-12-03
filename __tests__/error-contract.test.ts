import { exec as execCb } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { createContext, runInContext } from 'node:vm';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import type { ErrorMode } from '../src/core/interface.js';
import { codeGen } from '../src/openapi/index.js';

const exec = promisify(execCb);

const spec = {
	openapi: '3.0.0',
	info: { title: 'Errors', version: '1.0' },
	paths: {
		'/pets': {
			get: {
				operationId: 'getPet',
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
	},
};

async function generate(options: {
	adaptor?: 'fetch' | 'axios';
	errorMode?: ErrorMode;
}): Promise<string> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-errors-'));
	const specPath = path.join(dir, 'spec.json');
	await fs.writeFile(specPath, JSON.stringify(spec));
	const { code } = await codeGen({ docURL: specPath, output: '', ...options });
	await fs.rm(dir, { recursive: true, force: true });
	return code;
}

const fetchReturning = (status: number, body: unknown) =>
	(async () => ({
		ok: status >= 200 && status < 300,
		status,
		json: async () => body,
		text: async () => JSON.stringify(body),
	})) as unknown as typeof fetch;

/** Strip types and evaluate the generated module with a mocked `fetch`. */
function loadModule(
	code: string,
	fetchImpl: typeof fetch
): Record<string, () => Promise<unknown>> {
	const js = ts.transpileModule(code, {
		compilerOptions: {
			module: ts.ModuleKind.CommonJS,
			target: ts.ScriptTarget.ES2022,
		},
	}).outputText;
	const exports: Record<string, unknown> = {};
	runInContext(js, createContext({ exports, fetch: fetchImpl }));
	return exports as Record<string, () => Promise<unknown>>;
}

describe('error contract', () => {
	it('keeps the current behaviour when errorMode is omitted', async () => {
		const code = await generate({ adaptor: 'fetch' });
		expect(code).not.toContain('response.ok');
		expect(code).toContain('.then');
	});

	it('ignores unknown error modes from untyped config', async () => {
		const code = await generate({
			adaptor: 'fetch',
			errorMode: 'explode' as never,
		});
		expect(code).not.toContain('response.ok');
	});

	it('throws an error carrying status and body in throw mode', async () => {
		const code = await generate({ adaptor: 'fetch', errorMode: 'throw' });
		expect(code).toContain('if (!response.ok)');
		expect(code).toContain(
			'Object.assign(new Error(`HTTP ${response.status}`)'
		);
		expect(code).toContain('body: await response.text()');

		const mod = loadModule(code, fetchReturning(404, { message: 'nope' }));
		await expect(mod.getPetUsingGet()).rejects.toMatchObject({
			status: 404,
			body: '{"message":"nope"}',
		});
	});

	it('returns the success payload unwrapped in throw mode', async () => {
		const mod = loadModule(
			await generate({ adaptor: 'fetch', errorMode: 'throw' }),
			fetchReturning(200, { name: 'Rex' })
		);
		await expect(mod.getPetUsingGet()).resolves.toEqual({ name: 'Rex' });
	});

	it('returns a discriminated union in result mode', async () => {
		const code = await generate({ adaptor: 'fetch', errorMode: 'result' });
		expect(code).toContain('ok: false as const');
		expect(code).toContain('ok: true as const');
		expect(code).toContain('error: await response.text()');
		expect(code).toContain('data: (await response.json()) as Pet');

		const failure = loadModule(code, fetchReturning(404, { message: 'nope' }));
		await expect(failure.getPetUsingGet()).resolves.toEqual({
			ok: false,
			status: 404,
			error: '{"message":"nope"}',
		});

		const success = loadModule(code, fetchReturning(200, { name: 'Rex' }));
		await expect(success.getPetUsingGet()).resolves.toEqual({
			ok: true,
			status: 200,
			data: { name: 'Rex' },
		});
	});

	it('wraps axios results in a discriminated union', async () => {
		const code = await generate({ adaptor: 'axios', errorMode: 'result' });
		expect(code).toContain('try {');
		expect(code).toContain('const res = await axios<Pet>');
		expect(code).toContain('ok: true as const');
		expect(code).toContain('failure.response');
		expect(code).toContain('error: failure.response.data');
		expect(code).toContain('throw err');
	});

	it('generates type-checking result-mode code', async () => {
		const code = await generate({ adaptor: 'fetch', errorMode: 'result' });
		const file = path.join(os.tmpdir(), `apicodegen-errors-${process.pid}.ts`);
		await fs.writeFile(file, code);
		try {
			const { stderr } = await exec(`./node_modules/.bin/tsc ${file} --noEmit`);
			expect(stderr).toBeFalsy();
		} finally {
			await fs.rm(file, { force: true });
		}
	});
});
