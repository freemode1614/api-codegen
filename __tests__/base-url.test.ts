import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { codeGen } from '../src/openapi/index.js';

/** Auto baseURL comes from the spec when the caller does not set one. */
describe('inferred baseURL', () => {
	let tmpRoot: string;

	beforeEach(async () => {
		tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-baseurl-'));
	});

	afterEach(async () => {
		await fs.rm(tmpRoot, { recursive: true, force: true });
	});

	async function generate(spec: unknown, baseURL?: string): Promise<string> {
		const file = path.join(tmpRoot, 'spec.json');
		await fs.writeFile(file, JSON.stringify(spec));
		const { code } = await codeGen({ docURL: file, output: '', baseURL });
		return code;
	}

	it('uses the first OpenAPI 3 server URL', async () => {
		const code = await generate({
			openapi: '3.0.0',
			info: { title: 'x', version: '1' },
			servers: [{ url: 'https://api.example.com/v1/' }],
			paths: {
				'/pets': {
					get: {
						operationId: 'listPets',
						responses: { '200': { description: 'ok' } },
					},
				},
			},
		});

		expect(code).toContain('fetch(`https://api.example.com/v1/pets`');
	});

	it('fills server variables from their defaults', async () => {
		const code = await generate({
			openapi: '3.1.0',
			info: { title: 'x', version: '1' },
			servers: [
				{
					url: 'https://{region}.example.com/{version}',
					variables: {
						region: { default: 'eu' },
						version: { default: 'v2' },
					},
				},
			],
			paths: {
				'/pets': {
					get: {
						operationId: 'listPets',
						responses: { '200': { description: 'ok' } },
					},
				},
			},
		});

		expect(code).toContain('fetch(`https://eu.example.com/v2/pets`');
	});

	it('keeps a relative server URL relative', async () => {
		const code = await generate({
			openapi: '3.0.0',
			info: { title: 'x', version: '1' },
			servers: [{ url: '/api' }],
			paths: {
				'/pets': {
					get: {
						operationId: 'listPets',
						responses: { '200': { description: 'ok' } },
					},
				},
			},
		});

		expect(code).toContain('fetch(`/api/pets`');
	});

	it('prefers an explicit baseURL over the spec server', async () => {
		const code = await generate(
			{
				openapi: '3.0.0',
				info: { title: 'x', version: '1' },
				servers: [{ url: 'https://spec.example.com' }],
				paths: {
					'/pets': {
						get: {
							operationId: 'listPets',
							responses: { '200': { description: 'ok' } },
						},
					},
				},
			},
			'https://override.example.com'
		);

		expect(code).toContain('fetch(`https://override.example.com/pets`');
		expect(code).not.toContain('spec.example.com');
	});

	it('builds a Swagger 2 URL from schemes, host, and basePath', async () => {
		const code = await generate({
			swagger: '2.0',
			info: { title: 'x', version: '1' },
			schemes: ['https'],
			host: 'api.example.com',
			basePath: '/v2',
			paths: {
				'/pets': {
					get: {
						operationId: 'listPets',
						responses: { '200': { description: 'ok' } },
					},
				},
			},
		});

		expect(code).toContain('fetch(`https://api.example.com/v2/pets`');
	});

	it('lets an explicit empty baseURL disable server inference', async () => {
		const code = await generate(
			{
				openapi: '3.0.0',
				info: { title: 'x', version: '1' },
				servers: [{ url: 'https://api.example.com/v1' }],
				paths: {
					'/pets': {
						get: {
							operationId: 'listPets',
							responses: { '200': { description: 'ok' } },
						},
					},
				},
			},
			''
		);

		expect(code).toContain('fetch(`/pets`');
		expect(code).not.toContain('https://api.example.com');
	});

	it('stays relative when there is no usable server', async () => {
		const v3 = await generate({
			openapi: '3.0.0',
			info: { title: 'x', version: '1' },
			paths: {
				'/pets': {
					get: {
						operationId: 'listPets',
						responses: { '200': { description: 'ok' } },
					},
				},
			},
		});
		const v2 = await generate({
			swagger: '2.0',
			info: { title: 'x', version: '1' },
			paths: {
				'/pets': {
					get: {
						operationId: 'listPets',
						responses: { '200': { description: 'ok' } },
					},
				},
			},
		});

		expect(v3).toContain('fetch(`/pets`');
		expect(v2).toContain('fetch(`/pets`');
	});
});
