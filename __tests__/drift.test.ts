import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findDrift } from '../src/core/drift.js';

describe('--check drift detection', () => {
	let tmpRoot: string;

	beforeEach(async () => {
		tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-drift-'));
	});

	afterEach(async () => {
		await fs.rm(tmpRoot, { recursive: true, force: true });
	});

	it('reports no issues when the file matches', async () => {
		const output = path.join(tmpRoot, 'api.ts');
		await fs.writeFile(output, 'export {};\n');

		await expect(findDrift({ code: 'export {};\n' }, output)).resolves.toEqual(
			[]
		);
	});

	it('reports stale and missing files', async () => {
		const stale = path.join(tmpRoot, 'stale.ts');
		await fs.writeFile(stale, 'old\n');
		const missing = path.join(tmpRoot, 'missing.ts');

		await expect(findDrift({ code: 'new\n' }, stale)).resolves.toEqual([
			{ file: stale, reason: 'differs' },
		]);
		await expect(findDrift({ code: 'new\n' }, missing)).resolves.toEqual([
			{ file: missing, reason: 'missing' },
		]);
	});

	it('checks every generated file when split by tag', async () => {
		const output = path.join(tmpRoot, 'api');
		await fs.mkdir(output);
		await fs.writeFile(path.join(output, 'pets.ts'), 'same\n');

		const issues = await findDrift(
			{ code: '', files: { 'pets.ts': 'same\n', 'users.ts': 'new\n' } },
			output
		);

		expect(issues).toEqual([
			{ file: path.join(output, 'users.ts'), reason: 'missing' },
		]);
	});

	it('ignores extra files on disk', async () => {
		const output = path.join(tmpRoot, 'api');
		await fs.mkdir(output);
		await fs.writeFile(path.join(output, 'pets.ts'), 'same\n');
		await fs.writeFile(path.join(output, 'README.md'), 'not generated\n');

		await expect(
			findDrift({ code: '', files: { 'pets.ts': 'same\n' } }, output)
		).resolves.toEqual([]);
	});

	it('checks nested generated file names', async () => {
		const output = path.join(tmpRoot, 'api');

		await expect(
			findDrift({ code: '', files: { 'nested/pets.ts': 'new\n' } }, output)
		).resolves.toEqual([
			{ file: path.join(output, 'nested/pets.ts'), reason: 'missing' },
		]);
	});
});
