import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { codeGen } from '../src/openapi/index.js';

/**
 * Multipart fields that are not binary files: strings pass through, numbers use
 * String(), arrays/objects use JSON.stringify(), and refs keep their object.
 */
describe('multipart form-data fields', () => {
	let tmpRoot: string;

	beforeEach(async () => {
		tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-multipart-'));
	});

	afterEach(async () => {
		await fs.rm(tmpRoot, { recursive: true, force: true });
	});

	it('serializes primitive, array, object, and referenced fields', async () => {
		const spec = {
			openapi: '3.0.0',
			info: { title: 'Upload', version: '1' },
			paths: {
				'/upload': {
					post: {
						operationId: 'upload',
						requestBody: {
							content: {
								'multipart/form-data': {
									schema: {
										type: 'object',
										properties: {
											name: { type: 'string' },
											count: { type: 'number' },
											tags: { type: 'array', items: { type: 'string' } },
											meta: { type: 'object' },
											pet: { $ref: '#/components/schemas/Pet' },
											avatar: { type: 'string', format: 'binary' },
										},
									},
								},
							},
						},
						responses: { '200': { description: 'ok' } },
					},
				},
			},
			components: {
				schemas: {
					Pet: { type: 'object', properties: { id: { type: 'string' } } },
				},
			},
		};
		const file = path.join(tmpRoot, 'spec.json');
		await fs.writeFile(file, JSON.stringify(spec));

		const { code } = await codeGen({ docURL: file, output: '' });

		expect(code).toContain('fd.append("name", req["name"])');
		expect(code).toContain('fd.append("count", String(req["count"]))');
		expect(code).toContain('fd.append("tags", JSON.stringify(req["tags"]))');
		expect(code).toContain('fd.append("meta", JSON.stringify(req["meta"]))');
		expect(code).toContain('fd.append("pet", req["pet"])');
		expect(code).toContain('fd.append("avatar", req["avatar"])');
	});
});
