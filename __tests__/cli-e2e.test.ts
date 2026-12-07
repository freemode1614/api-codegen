import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const spec = 'api-docs/openapi/3.0/json/petstore.json';

type RunResult = { code: number; stdout: string; stderr: string };

async function run(args: string[]): Promise<RunResult> {
	try {
		const { stdout, stderr } = await execFileAsync(
			process.execPath,
			['bin/cli.cjs', ...args],
			{ maxBuffer: 10 * 1024 * 1024 }
		);
		return { code: 0, stdout, stderr };
	} catch (error) {
		const failed = error as { code?: number; stdout?: string; stderr?: string };
		return {
			code: failed.code ?? 1,
			stdout: failed.stdout ?? '',
			stderr: failed.stderr ?? '',
		};
	}
}

/** Exercises the built CLI entry point, not just the library. */
describe('CLI end-to-end', () => {
	let tmpRoot: string;

	beforeEach(async () => {
		tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-cli-'));
	});

	afterEach(async () => {
		await fs.rm(tmpRoot, { recursive: true, force: true });
	});

	it('an empty --baseURL emits relative paths', async () => {
		const output = path.join(tmpRoot, 'api.ts');
		const result = await run(['-s', spec, '-b', '', '-o', output]);

		expect(result.code).toBe(0);
		const code = await fs.readFile(output, 'utf8');
		expect(code).toContain('fetch(`/pet/');
		expect(code).not.toContain('petstore.swagger.io');
	});

	it('--check exits 0 in sync, 1 when stale or missing', async () => {
		const output = path.join(tmpRoot, 'api.ts');
		await run(['-s', spec, '-o', output]);

		const inSync = await run(['-s', spec, '-o', output, '--check']);
		expect(inSync.code).toBe(0);
		expect(inSync.stdout).toContain('up to date');

		await fs.appendFile(output, '\n// drift\n');
		const stale = await run(['-s', spec, '-o', output, '--check']);
		expect(stale.code).toBe(1);
		expect(stale.stdout).toContain('out of date');
		expect(stale.stdout).toContain('differs');

		await fs.rm(output);
		const missing = await run(['-s', spec, '-o', output, '--check']);
		expect(missing.code).toBe(1);
		expect(missing.stdout).toContain('missing');
	});

	it('--check never writes the output', async () => {
		const output = path.join(tmpRoot, 'api.ts');
		const result = await run(['-s', spec, '-o', output, '--check']);

		expect(result.code).toBe(1);
		await expect(fs.access(output)).rejects.toThrow();
	});

	it('--typecheck reports the axios missing-client case', async () => {
		const output = path.join(tmpRoot, 'api.ts');
		const result = await run([
			'-s',
			spec,
			'-a',
			'axios',
			'-o',
			output,
			'--typecheck',
		]);

		expect(result.code).toBe(0);
		expect(result.stdout).toContain('Type check failed');
	});

	it('writes split-by-tag files and checks every one of them', async () => {
		const output = path.join(tmpRoot, 'api');
		const generated = await run([
			'-s',
			spec,
			'-o',
			output,
			'--split-by',
			'tag',
		]);

		expect(generated.code).toBe(0);
		const names = (await fs.readdir(output)).sort();
		expect(names).toEqual([
			'index.ts',
			'pet.ts',
			'store.ts',
			'types.ts',
			'user.ts',
		]);

		const inSync = await run([
			'-s',
			spec,
			'-o',
			output,
			'--split-by',
			'tag',
			'--check',
		]);
		expect(inSync.code).toBe(0);

		await fs.appendFile(path.join(output, 'store.ts'), '\n// drift\n');
		const stale = await run([
			'-s',
			spec,
			'-o',
			output,
			'--split-by',
			'tag',
			'--check',
		]);
		expect(stale.code).toBe(1);
		expect(stale.stdout).toContain('store.ts');
	});

	it('exits non-zero with a readable error for a missing spec', async () => {
		const result = await run([
			'-s',
			path.join(tmpRoot, 'nope.json'),
			'-o',
			path.join(tmpRoot, 'api.ts'),
		]);

		expect(result.code).not.toBe(0);
		expect(result.stderr).toContain('E_SPEC_NOT_FOUND');
	});

	it('exits non-zero with a readable error for malformed JSON', async () => {
		const specPath = path.join(tmpRoot, 'broken.json');
		await fs.writeFile(specPath, '{ not json');
		const result = await run([
			'-s',
			specPath,
			'-o',
			path.join(tmpRoot, 'api.ts'),
		]);

		expect(result.code).not.toBe(0);
		expect(result.stderr).toContain('E_SPEC_PARSE_FAILED');
	});

	it('--json reports generation as parseable JSON without human output', async () => {
		const output = path.join(tmpRoot, 'api.ts');
		const result = await run(['-s', spec, '-o', output, '--json']);

		expect(result.code).toBe(0);
		expect(result.stdout).not.toContain('\x1b');
		const report = JSON.parse(result.stdout);
		expect(report).toMatchObject({
			schemaVersion: 1,
			command: 'generate',
			status: 'ok',
			results: [
				{
					name: spec,
					output,
					status: 'generated',
					endpoints: expect.any(Number),
					schemas: expect.any(Number),
					duration: expect.any(Number),
				},
			],
		});
		await fs.access(output);
	});

	it('--json reports drift for --check and exits 1', async () => {
		const output = path.join(tmpRoot, 'api.ts');
		await run(['-s', spec, '-o', output]);

		const inSync = await run(['-s', spec, '-o', output, '--check', '--json']);
		expect(inSync.code).toBe(0);
		expect(JSON.parse(inSync.stdout)).toMatchObject({
			command: 'check',
			status: 'ok',
			results: [{ output, status: 'up-to-date' }],
		});

		await fs.appendFile(output, '\n// drift\n');
		const stale = await run(['-s', spec, '-o', output, '--check', '--json']);
		expect(stale.code).toBe(1);
		expect(JSON.parse(stale.stdout)).toMatchObject({
			command: 'check',
			status: 'drift',
			results: [
				{
					output,
					status: 'drift',
					issues: [{ file: output, reason: 'differs' }],
				},
			],
		});
	});

	it('--json reports parse failures as structured errors', async () => {
		const specPath = path.join(tmpRoot, 'broken.json');
		await fs.writeFile(specPath, '{ not json');
		const result = await run([
			'-s',
			specPath,
			'-o',
			path.join(tmpRoot, 'api.ts'),
			'--json',
		]);

		expect(result.code).toBe(1);
		expect(result.stdout).not.toContain('\x1b');
		const report = JSON.parse(result.stdout);
		expect(report).toMatchObject({
			schemaVersion: 1,
			command: 'generate',
			status: 'error',
			error: { code: 'E_SPEC_PARSE_FAILED' },
		});
	});

	it('--manifest writes stable operation metadata', async () => {
		const output = path.join(tmpRoot, 'api.ts');
		const manifestPath = path.join(tmpRoot, 'api-manifest.json');
		const args = ['-s', spec, '-o', output, '--manifest', manifestPath];

		const result = await run(args);
		expect(result.code).toBe(0);
		const first = await fs.readFile(manifestPath, 'utf8');
		const manifest = JSON.parse(first);

		expect(manifest).toMatchObject({
			manifestVersion: 1,
			generatorVersion: expect.any(String),
			baseURL: 'http://petstore.swagger.io/v2',
		});
		expect(manifest.operations).toHaveLength(20);
		expect(manifest.enums.PetStatus).toEqual([
			'available',
			'pending',
			'sold',
		]);
		expect(manifest.schemas.Pet).toMatchObject({
			type: 'object',
			properties: {
				category: { $ref: '#/schemas/Category' },
				tags: {
					type: 'array',
					items: { $ref: '#/schemas/Tag' },
				},
				status: { enum: ['available', 'pending', 'sold'] },
			},
			required: ['name', 'photoUrls'],
		});
		expect(
			manifest.operations.find(
				(operation: { operationId: string }) =>
					operation.operationId === 'getPetById'
			)
		).toEqual({
			operationId: 'getPetById',
			method: 'get',
			path: '/pet/{petId}',
			tags: ['pet'],
			summary: 'Find pet by ID',
			description: 'Returns a single pet',
			parameters: [
				{
					name: 'petId',
					in: 'path',
					required: true,
					type: 'integer',
					description: 'ID of pet to return',
					schema: { type: 'integer', format: 'int64' },
				},
			],
			requestBody: [],
			responses: [
				{
					status: '200',
					mediaType: 'application/xml',
					type: 'Pet',
					schema: { $ref: '#/schemas/Pet' },
				},
				{
					status: '200',
					mediaType: 'application/json',
					type: 'Pet',
					schema: { $ref: '#/schemas/Pet' },
				},
			],
			security: [{ api_key: [] }],
		});

		await run(args);
		expect(await fs.readFile(manifestPath, 'utf8')).toBe(first);
	});

	it('--check compares the manifest without writing it', async () => {
		const output = path.join(tmpRoot, 'api.ts');
		const manifestPath = path.join(tmpRoot, 'api-manifest.json');
		const args = [
			'-s',
			spec,
			'-o',
			output,
			'--manifest',
			manifestPath,
			'--check',
		];

		await run(['-s', spec, '-o', output, '--manifest', manifestPath]);
		const inSync = await run(args);
		expect(inSync.code).toBe(0);

		await fs.appendFile(manifestPath, '\n');
		const stale = await run(args);
		expect(stale.code).toBe(1);
		expect(stale.stdout).toContain('out of date');
		expect(stale.stdout).toContain(manifestPath);

		await fs.rm(manifestPath);
		const missing = await run(args);
		expect(missing.code).toBe(1);
		expect(missing.stdout).toContain('missing');
		await expect(fs.access(manifestPath)).rejects.toThrow();
	});

	it('--agent-docs writes a deterministic client reference', async () => {
		const output = path.join(tmpRoot, 'api.ts');
		const docsPath = path.join(tmpRoot, 'AGENTS.md');
		const args = ['-s', spec, '-o', output, '--agent-docs', docsPath];

		const result = await run(args);
		expect(result.code).toBe(0);
		const first = await fs.readFile(docsPath, 'utf8');

		expect(first).toContain('# API client');
		expect(first).toContain('Base URL: `http://petstore.swagger.io/v2`');
		expect(first).toContain('Adaptor: `fetch`');
		expect(first).toContain('Declared schemes: `api_key`, `petstore_auth`');
		expect(first).toContain('| `getPetById` | GET | `/pet/{petId}` | api_key |');
		expect(first).toContain('`baseURL: \'\'`');
		expect(first).not.toContain('Bearer ');

		await run(args);
		expect(await fs.readFile(docsPath, 'utf8')).toBe(first);
	});

	it('--check compares agent docs without writing them', async () => {
		const output = path.join(tmpRoot, 'api.ts');
		const docsPath = path.join(tmpRoot, 'AGENTS.md');
		const args = [
			'-s',
			spec,
			'-o',
			output,
			'--agent-docs',
			docsPath,
			'--check',
		];

		await run(['-s', spec, '-o', output, '--agent-docs', docsPath]);
		const inSync = await run(args);
		expect(inSync.code).toBe(0);

		await fs.appendFile(docsPath, '\n');
		const stale = await run(args);
		expect(stale.code).toBe(1);
		expect(stale.stdout).toContain('out of date');
		expect(stale.stdout).toContain(docsPath);

		await fs.rm(docsPath);
		const missing = await run(args);
		expect(missing.code).toBe(1);
		expect(missing.stdout).toContain('missing');
		await expect(fs.access(docsPath)).rejects.toThrow();
	});

	it('--tools writes stable JSON Schema tool definitions', async () => {
		const output = path.join(tmpRoot, 'api.ts');
		const toolsPath = path.join(tmpRoot, 'tools.json');
		const args = ['-s', spec, '-o', output, '--tools', toolsPath];

		const result = await run(args);
		expect(result.code).toBe(0);
		const first = await fs.readFile(toolsPath, 'utf8');
		const file = JSON.parse(first);

		expect(file).toMatchObject({
			toolVersion: 1,
			generatorVersion: expect.any(String),
		});
		expect(file.tools).toHaveLength(20);
		expect(
			file.tools.find((tool: { name: string }) => tool.name === 'getPetById')
		).toEqual({
			name: 'getPetById',
			description: 'Find pet by ID — GET /pet/{petId}',
			inputSchema: {
				type: 'object',
				properties: {
					petId: {
						type: 'integer',
						format: 'int64',
						description: 'ID of pet to return',
					},
				},
				required: ['petId'],
				additionalProperties: false,
			},
		});
		expect(
			file.tools.find((tool: { name: string }) => tool.name === 'addPet')
				.inputSchema.properties.body
		).toMatchObject({
			type: 'object',
			properties: {
				name: { type: 'string' },
				status: { enum: ['available', 'pending', 'sold'] },
			},
			required: ['name', 'photoUrls'],
		});

		await run(args);
		expect(await fs.readFile(toolsPath, 'utf8')).toBe(first);
	});

	it('--check compares tools without writing them', async () => {
		const output = path.join(tmpRoot, 'api.ts');
		const toolsPath = path.join(tmpRoot, 'tools.json');
		const args = ['-s', spec, '-o', output, '--tools', toolsPath, '--check'];

		await run(['-s', spec, '-o', output, '--tools', toolsPath]);
		const inSync = await run(args);
		expect(inSync.code).toBe(0);

		await fs.appendFile(toolsPath, '\n');
		const stale = await run(args);
		expect(stale.code).toBe(1);
		expect(stale.stdout).toContain('out of date');
		expect(stale.stdout).toContain(toolsPath);

		await fs.rm(toolsPath);
		const missing = await run(args);
		expect(missing.code).toBe(1);
		expect(missing.stdout).toContain('missing');
		await expect(fs.access(toolsPath)).rejects.toThrow();
	});

	it('--json rejects --watch with a structured error', async () => {
		const output = path.join(tmpRoot, 'api.ts');
		const result = await run([
			'-s',
			spec,
			'-o',
			output,
			'--json',
			'--watch',
		]);

		expect(result.code).toBe(1);
		expect(JSON.parse(result.stdout)).toMatchObject({
			status: 'error',
			error: { code: 'E_CONFIG_INVALID' },
		});
	});

	it('artifact flags require a single API config', async () => {
		const configPath = path.join(tmpRoot, 'apicodegen.config.json');
		const specPath = path.resolve(spec);
		await fs.writeFile(
			configPath,
			JSON.stringify({
				specs: [
					{ spec: specPath, output: path.join(tmpRoot, 'a.ts') },
					{ spec: specPath, output: path.join(tmpRoot, 'b.ts') },
				],
			})
		);

		for (const flag of ['--manifest', '--agent-docs', '--tools']) {
			const target = path.join(tmpRoot, `out-${flag.slice(2)}.txt`);
			const result = await run(['--config', configPath, flag, target]);

			expect(result.code, flag).toBe(1);
			expect(result.stdout + result.stderr, flag).toContain(
				'single API config'
			);
			await expect(fs.access(target), flag).rejects.toThrow();
		}
	});
});
