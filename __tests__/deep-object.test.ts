import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { codeGen } from '../src/openapi/index.js';

describe('deepObject query parameters', () => {
	let tmpRoot: string;

	beforeEach(async () => {
		tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-deep-'));
	});

	afterEach(async () => {
		await fs.rm(tmpRoot, { recursive: true, force: true });
	});

	it('serializes nested objects as name[key][nested] params', async () => {
		const spec = {
			openapi: '3.0.0',
			info: { title: 'Search', version: '1' },
			paths: {
				'/search': {
					get: {
						operationId: 'search',
						parameters: [
							{
								name: 'filter',
								in: 'query',
								style: 'deepObject',
								explode: true,
								schema: {
									type: 'object',
									properties: {
										name: { type: 'string' },
										nested: {
											type: 'object',
											properties: { id: { type: 'string' } },
										},
									},
								},
							},
						],
						responses: { '200': { description: 'ok' } },
					},
				},
			},
		};
		const file = path.join(tmpRoot, 'spec.json');
		await fs.writeFile(file, JSON.stringify(spec));

		const { code } = await codeGen({ docURL: file, output: '' });

		expect(code).toContain('const addDeepObject');
		expect(code).toContain('for (const [k, v] of Object.entries(value))');
		expect(code).toContain('q.append(`${prefix}[${k}]`, String(v))');
		expect(code).toContain(
			'addDeepObject("filter", filter as Record<string, unknown>)'
		);
		expect(code).toContain('if (filter != null)');
	});

	it('keeps array values nested under their key', async () => {
		const spec = {
			openapi: '3.0.0',
			info: { title: 'Search', version: '1' },
			paths: {
				'/search': {
					get: {
						operationId: 'search',
						parameters: [
							{
								name: 'filter',
								in: 'query',
								required: true,
								style: 'deepObject',
								explode: true,
								schema: {
									type: 'object',
									properties: {
										tags: { type: 'array', items: { type: 'string' } },
										limit: { type: 'integer' },
									},
								},
							},
						],
						responses: { '200': { description: 'ok' } },
					},
				},
			},
		};
		const file = path.join(tmpRoot, 'arrays.json');
		await fs.writeFile(file, JSON.stringify(spec));

		const { code } = await codeGen({ docURL: file, output: '' });

		expect(code).toContain('typeof v === "object"');
		expect(code).toContain('if (v != null)');
		expect(code).not.toContain('if (filter != null)');
	});
});
