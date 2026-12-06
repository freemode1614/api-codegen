import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { codeGen } from '../src/openapi/index.js';

const execFileAsync = promisify(execFile);

const strictTsc = (file: string) =>
	execFileAsync('./node_modules/.bin/tsc', [
		'--noEmit',
		'--strict',
		'--skipLibCheck',
		file,
	]);

/** Representative real specs plus every option that changes the output shape. */
describe('release matrix: generated clients compile under strict mode', () => {
	let tmpRoot: string;

	beforeEach(async () => {
		tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-release-'));
	});

	afterEach(async () => {
		await fs.rm(tmpRoot, { recursive: true, force: true });
	});

	const specs = [
		'api-docs/openapi/2.0/json/petstore.json',
		'api-docs/openapi/3.0/json/petstore.json',
		'api-docs/openapi/3.1/json/petstore.json',
		'api-docs/openapi/3.0/json/file-uploads.json',
		'api-docs/openapi/3.0/json/discriminators.json',
		'api-docs/openapi/3.0/json/parameters-style.json',
	];

	it.each(specs)('generates %s', async (spec) => {
		const output = path.join(tmpRoot, `${path.basename(spec, '.json')}.ts`);

		const { code } = await codeGen({ docURL: path.resolve(spec), output });
		expect(code.length).toBeGreaterThan(0);

		await strictTsc(output);
	});

	it.each([
		'throw',
		'result',
	] as const)('errorMode %s type-checks', async (errorMode) => {
		const output = path.join(tmpRoot, `errors-${errorMode}.ts`);
		await codeGen({
			docURL: path.resolve('api-docs/openapi/3.0/json/petstore.json'),
			output,
			errorMode,
		});
		await strictTsc(output);
	});

	it('split-by-tag files type-check together', async () => {
		const output = path.join(tmpRoot, 'split');
		await codeGen({
			docURL: path.resolve('api-docs/openapi/3.0/json/petstore.json'),
			output,
			splitBy: 'tag',
		});

		await strictTsc(path.join(output, 'index.ts'));
	});

	it('filtered output drops the excluded operations and still type-checks', async () => {
		const output = path.join(tmpRoot, 'filtered.ts');
		const { code } = await codeGen({
			docURL: path.resolve('api-docs/openapi/3.0/json/petstore.json'),
			output,
			includeTags: ['pet'],
			excludePaths: ['/store'],
		});

		expect(code).toContain('/pet/');
		expect(code).not.toContain('/store/');
		await strictTsc(output);
	});

	it('split-by-tag only writes files for included tags', async () => {
		const output = path.join(tmpRoot, 'split-filter');
		const result = await codeGen({
			docURL: path.resolve('api-docs/openapi/3.0/json/petstore.json'),
			output,
			splitBy: 'tag',
			includeTags: ['pet'],
		});

		const names = Object.keys(result.files ?? {}).sort();
		expect(names).toEqual(['index.ts', 'pet.ts', 'types.ts']);
		await strictTsc(path.join(output, 'index.ts'));
	});

	it('is deterministic across sequential and concurrent runs', async () => {
		const docURL = path.resolve('api-docs/openapi/3.0/json/petstore.json');
		const [first, second] = await Promise.all([
			codeGen({ docURL, output: '' }),
			codeGen({ docURL, output: '' }),
		]);
		const third = await codeGen({ docURL, output: '' });

		expect(first.code).toBe(second.code);
		expect(third.code).toBe(first.code);
	});
});
