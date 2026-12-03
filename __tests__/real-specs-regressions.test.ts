import { exec as execCb } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { codeGen } from '../src/openapi/index.js';

const exec = promisify(execCb);

// Shapes pulled from real specs (GitHub REST, FastAPI exports) that used to
// crash generation or emit code that did not type-check.
const spec = {
	openapi: '3.0.0',
	info: { title: 'Real spec regressions', version: '1.0' },
	paths: {
		'/config': {
			get: {
				operationId: 'getConfig',
				description: 'Matches release/*/* patterns and */ in text.',
				parameters: [
					{
						name: 'package',
						in: 'query',
						schema: { type: 'string' },
					},
				],
				responses: {
					'200': {
						description: 'ok',
						content: {
							'application/json': {
								schema: { $ref: '#/components/schemas/Config' },
							},
						},
					},
				},
			},
		},
		'/upload': {
			post: {
				operationId: 'upload',
				requestBody: {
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
	components: {
		schemas: {
			// Shadows the DOM `Blob`; file parameters must still resolve.
			Blob: { type: 'object', properties: { sha: { type: 'string' } } },
			Config: {
				type: 'object',
				properties: {
					level: {
						type: 'string',
						enum: ['low', 'high', null],
						nullable: true,
					},
					reaction: { type: 'string', enum: ['+1', '-1', 'eyes'] },
				},
				additionalProperties: {
					type: 'string',
					enum: ['low', 'high'],
				},
			},
		},
	},
};

describe('real-spec regressions', () => {
	let tmpRoot: string;
	let code: string;

	beforeAll(async () => {
		tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-real-'));
		const file = path.join(tmpRoot, 'spec.json');
		await fs.writeFile(file, JSON.stringify(spec));
		({ code } = await codeGen({ docURL: file, output: '' }));
	});

	afterAll(async () => {
		await fs.rm(tmpRoot, { recursive: true, force: true });
	});

	it('drops null enum members instead of crashing', () => {
		expect(code).toContain('export enum ConfigLevel');
		expect(code).not.toContain('"null" =');
		expect(code).toMatch(/level\?: ConfigLevel \| null/);
	});

	it('names anonymous enums instead of emitting `enum {}`', () => {
		expect(code).toContain('export enum EnumLowHigh');
		expect(code).not.toContain('export enum {');
	});

	it('escapes comment closers inside JSDoc', () => {
		expect(code).toContain('release/*\\/');
		expect(code).toContain('*\\/ in text');
	});

	it('keeps enum keys unique for `+1` / `-1`', () => {
		// Duplicate keys would fail the `tsc` check below; here we only need to
		// prove the non-identifier members survive generation.
		expect(code).toContain('= "+1"');
		expect(code).toContain('= "-1"');
	});

	it('aliases keyword parameters instead of emitting `package`', () => {
		expect(code).toContain('package: package_');
		expect(code).not.toContain('    package,\n');
	});

	it('resolves file bodies even when a schema is named Blob', () => {
		expect(code).toContain('req: globalThis.Blob');
	});

	it('generates type-checking code', async () => {
		const file = path.join(tmpRoot, 'api.ts');
		await fs.writeFile(file, code);
		const { stderr } = await exec(
			`./node_modules/.bin/tsc ${file} --noEmit --skipLibCheck`
		);
		expect(stderr).toBeFalsy();
	});
});
