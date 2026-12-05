import { exec as execCb } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { codeGen } from '../src/openapi/index.js';

const exec = promisify(execCb);

const spec = {
	openapi: '3.0.0',
	info: { title: 'Split', version: '1.0' },
	paths: {
		'/pets': {
			get: {
				operationId: 'listPets',
				tags: ['pets'],
				responses: {
					'200': {
						description: 'ok',
						content: {
							'application/json': {
								schema: {
									type: 'array',
									items: { $ref: '#/components/schemas/Pet' },
								},
							},
						},
					},
				},
			},
		},
		'/orders': {
			get: {
				operationId: 'listOrders',
				tags: ['store'],
				responses: {
					'200': {
						description: 'ok',
						content: {
							'application/json': {
								schema: {
									type: 'array',
									items: { $ref: '#/components/schemas/Pet' },
								},
							},
						},
					},
				},
			},
		},
		'/health': {
			get: {
				operationId: 'getHealth',
				responses: { '200': { description: 'ok' } },
			},
		},
	},
	components: {
		schemas: {
			Pet: { type: 'object', properties: { name: { type: 'string' } } },
		},
	},
};

describe('multi-file output', () => {
	let tmpRoot: string;

	beforeEach(async () => {
		tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-split-'));
	});

	afterEach(async () => {
		await fs.rm(tmpRoot, { recursive: true, force: true });
	});

	it('writes types, one file per tag, untagged and index', async () => {
		const file = path.join(tmpRoot, 'spec.json');
		const output = path.join(tmpRoot, 'api');
		await fs.writeFile(file, JSON.stringify(spec));

		const result = await codeGen({ docURL: file, output, splitBy: 'tag' });

		const names = (await fs.readdir(output)).sort();
		expect(names).toEqual([
			'default.ts',
			'index.ts',
			'pets.ts',
			'store.ts',
			'types.ts',
		]);

		const types = await fs.readFile(path.join(output, 'types.ts'), 'utf8');
		expect(types).toContain('export type Pet =');

		const pets = await fs.readFile(path.join(output, 'pets.ts'), 'utf8');
		expect(pets).toMatch(
			/import type \{ Pet(?:, RequestOptions)? \} from ["']\.\/types\.js["'];/
		);
		expect(pets).toContain('listPetsUsingGet');
		expect(pets).not.toContain('listOrdersUsingGet');
		expect(pets).not.toContain('export type Pet');

		const store = await fs.readFile(path.join(output, 'store.ts'), 'utf8');
		expect(store).toContain('listOrdersUsingGet');
		expect(store).not.toContain('listPetsUsingGet');

		const index = await fs.readFile(path.join(output, 'index.ts'), 'utf8');
		expect(index).toContain('export * from "./types.js";');
		expect(index).toContain('export * from "./pets.js";');
		expect(index).toContain('export * from "./store.js";');
		expect(result.files?.['index.ts']).toBe(result.code);
	});

	it('type-checks the generated entry point', async () => {
		const file = path.join(tmpRoot, 'spec.json');
		const output = path.join(tmpRoot, 'api');
		await fs.writeFile(file, JSON.stringify(spec));
		await codeGen({ docURL: file, output, splitBy: 'tag' });

		const { stderr } = await exec(
			`./node_modules/.bin/tsc ${path.join(output, 'index.ts')} --noEmit`
		);
		expect(stderr).toBeFalsy();
	});

	it('keeps single-file behaviour when splitBy is omitted', async () => {
		const file = path.join(tmpRoot, 'spec.json');
		const output = path.join(tmpRoot, 'api.ts');
		await fs.writeFile(file, JSON.stringify(spec));

		const result = await codeGen({ docURL: file, output });

		expect(result.files).toBeUndefined();
		const code = await fs.readFile(output, 'utf8');
		expect(code).toContain('export type Pet =');
		expect(code).toContain('listPetsUsingGet');
		expect(code).toContain('listOrdersUsingGet');
	});

	it('deduplicates tag file names and prepends client source', async () => {
		const file = path.join(tmpRoot, 'spec-dup.json');
		const dupSpec = {
			...spec,
			paths: {
				'/a': {
					get: {
						operationId: 'a',
						tags: ['My Tag'],
						responses: { '200': { description: 'ok' } },
					},
				},
				'/b': {
					get: {
						operationId: 'b',
						tags: ['my-tag'],
						responses: { '200': { description: 'ok' } },
					},
				},
			},
		};
		await fs.writeFile(file, JSON.stringify(dupSpec));
		const output = path.join(tmpRoot, 'api-dup');

		await codeGen({
			docURL: file,
			output,
			splitBy: 'tag',
			importClientSource: '// client source',
		});

		const names = (await fs.readdir(output)).sort();
		expect(names).toContain('my-tag.ts');
		expect(names).toContain('my-tag-2.ts');
		expect(await fs.readFile(path.join(output, 'my-tag.ts'), 'utf8')).toContain(
			'// client source'
		);
	});

	it('prepends client source for single-file output', async () => {
		const file = path.join(tmpRoot, 'spec-single.json');
		const output = path.join(tmpRoot, 'single.ts');
		await fs.writeFile(file, JSON.stringify(spec));

		await codeGen({ docURL: file, output, importClientSource: '// single' });

		expect(await fs.readFile(output, 'utf8')).toContain('// single');
	});
});
