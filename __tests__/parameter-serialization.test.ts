import cp from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { codeGen } from '../src/openapi/index.js';

const exec = promisify(cp.exec);

const spec = {
	openapi: '3.0.0',
	info: { title: 'Params', version: '1.0' },
	paths: {
		'/pets/{petId}': {
			get: {
				operationId: 'getPet',
				parameters: [
					{
						name: 'petId',
						in: 'path',
						required: true,
						schema: { type: 'string' },
					},
					{
						name: 'q',
						in: 'query',
						schema: { type: 'string' },
					},
					{
						name: 'tags',
						in: 'query',
						schema: { type: 'array', items: { type: 'string' } },
					},
					{
						name: 'ids',
						in: 'query',
						explode: false,
						schema: { type: 'array', items: { type: 'string' } },
					},
					{
						name: 'spaced',
						in: 'query',
						style: 'spaceDelimited',
						explode: false,
						schema: { type: 'array', items: { type: 'string' } },
					},
					{
						name: 'piped',
						in: 'query',
						style: 'pipeDelimited',
						explode: false,
						schema: { type: 'array', items: { type: 'string' } },
					},
					{
						name: 'session',
						in: 'cookie',
						schema: { type: 'string' },
					},
				],
				responses: { '200': { description: 'ok' } },
			},
		},
	},
};

async function generate(adaptor: 'fetch' | 'axios'): Promise<string> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-params-'));
	const specPath = path.join(dir, 'spec.json');
	await fs.writeFile(specPath, JSON.stringify(spec));
	const { code } = await codeGen({
		docURL: specPath,
		output: '',
		adaptor,
	});
	await fs.rm(dir, { recursive: true, force: true });
	return code;
}

describe('parameter serialization', () => {
	it('encodes path params and omits undefined query params', async () => {
		const code = await generate('fetch');

		expect(code).toContain('encodeURIComponent(String(petId))');
		// Optional scalar query param is guarded; the internal URLSearchParams
		// variable is renamed so a parameter named `q` cannot shadow it.
		expect(code).toMatch(/if \(q != null\) \{\s+q2\.append\("q"/);
		expect(code).toContain('new URLSearchParams()');
	});

	it('honours array explode and delimiter styles', async () => {
		const code = await generate('fetch');

		// Default form + explode=true → repeated keys.
		expect(code).toMatch(/for \(const v of tags \?\? \[\]\)/);
		expect(code).toContain('.append("tags", String(v))');
		// explode=false → comma joined.
		expect(code).toContain('ids.join(",")');
		expect(code).toContain('spaced.join(" ")');
		expect(code).toContain('piped.join("|")');
	});

	it('emits cookie parameters as a Cookie header for both adaptors', async () => {
		for (const adaptor of ['fetch', 'axios'] as const) {
			const code = await generate(adaptor);
			expect(code).toContain('Cookie');
			expect(code).toContain('session=');
			expect(code).toContain('.filter(Boolean)');
			expect(code).toContain('.join("; ")');
		}
	});

	it('generated parameter code type-checks', async () => {
		const code = await generate('fetch');
		const file = path.join(os.tmpdir(), `apicodegen-params-${process.pid}.ts`);
		await fs.writeFile(file, code);
		try {
			const { stderr } = await exec(`./node_modules/.bin/tsc ${file} --noEmit`);
			expect(stderr).toBeFalsy();
		} finally {
			await fs.rm(file, { force: true });
		}
	});
});
