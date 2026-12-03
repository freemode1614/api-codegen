import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApicodegenError } from '../src/core/errors.js';
import { Generator } from '../src/core/generator/index.js';

describe('Generator.write', () => {
	let tmpRoot: string;

	beforeEach(async () => {
		tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-write-'));
	});

	afterEach(async () => {
		await fs.rm(tmpRoot, { recursive: true, force: true });
	});

	it('creates parent directories before writing', async () => {
		const output = path.join(tmpRoot, 'nested', 'deeper', 'api.ts');

		await Generator.write('export const ok = true;\n', output);

		await expect(fs.readFile(output, 'utf8')).resolves.toBe(
			'export const ok = true;\n'
		);
	});

	it('throws an ApicodegenError when the output path is not writable', async () => {
		const blocker = path.join(tmpRoot, 'blocker');
		await fs.writeFile(blocker, 'not a directory');
		const output = path.join(blocker, 'api.ts');

		const error = await Generator.write(
			'export const ok = true;\n',
			output
		).catch((reason: unknown) => reason);

		expect(error).toBeInstanceOf(ApicodegenError);
		expect(error).toMatchObject({
			code: 'E_GENERATION_FAILED',
			location: output,
		});
	});
});
