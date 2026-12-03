import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { exec as execCb } from 'node:child_process';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { codeGen } from '../src/openapi/index.js';

const exec = promisify(execCb);

// Network-dependent matrix. Run with `pnpm verify:specs`.
const enabled = process.env.REAL_SPECS === '1';

const specs = [
	{
		name: 'Petstore 3.1',
		docURL: path.resolve('api-docs/openapi/3.1/json/petstore.json'),
	},
	{
		name: 'GitHub REST',
		docURL:
			'https://raw.githubusercontent.com/github/rest-api-description/main/descriptions/api.github.com/api.github.com.json',
		timeout: 240_000,
	},
	{
		name: 'FastAPI export',
		docURL:
			'https://raw.githubusercontent.com/speakeasy-api/examples/main/framework-fastapi/openapi.json',
	},
];

describe.skipIf(!enabled)('real spec matrix', () => {
	let tmpRoot: string;

	beforeAll(async () => {
		tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-matrix-'));
	});

	afterAll(async () => {
		await fs.rm(tmpRoot, { recursive: true, force: true });
	});

	for (const spec of specs) {
		it(
			`generates and type-checks ${spec.name}`,
			async () => {
				const output = path.join(
					tmpRoot,
					`${spec.name.replaceAll(/\W+/g, '-')}.ts`
				);
				const { code } = await codeGen({ docURL: spec.docURL, output });
				expect(code.length).toBeGreaterThan(0);

				let output_ = '';
				try {
					await exec(`./node_modules/.bin/tsc ${output} --noEmit --skipLibCheck`);
				} catch (error) {
					const failure = error as { stdout?: string; stderr?: string };
					output_ = `${failure.stdout ?? ''}${failure.stderr ?? ''}`;
				}
				expect(output_).toBeFalsy();
			},
			spec.timeout ?? 120_000
		);
	}
});
