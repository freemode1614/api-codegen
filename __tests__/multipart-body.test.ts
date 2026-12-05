import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { codeGen } from '../src/openapi/index.js';

const execFileAsync = promisify(execFile);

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
										required: ['name', 'count'],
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
		expect(code).toMatch(
			/req\["tags"\] &&\s*fd\.append\("tags", JSON\.stringify\(req\["tags"\]\)\)/
		);
		expect(code).toMatch(
			/req\["meta"\] &&\s*fd\.append\("meta", JSON\.stringify\(req\["meta"\]\)\)/
		);
		expect(code).toMatch(/req\["pet"\] &&\s*fd\.append\("pet", req\["pet"\]\)/);
		expect(code).toMatch(
			/req\["avatar"\] &&\s*fd\.append\("avatar", req\["avatar"\]\)/
		);
	});

	it('sends a text-only multipart body', async () => {
		const spec = {
			openapi: '3.0.0',
			info: { title: 'Upload', version: '1' },
			paths: {
				'/upload': {
					post: {
						operationId: 'uploadText',
						requestBody: {
							content: {
								'multipart/form-data': {
									schema: {
										type: 'object',
										required: ['name'],
										properties: {
											name: { type: 'string' },
											count: { type: 'number' },
										},
									},
								},
							},
						},
						responses: { '200': { description: 'ok' } },
					},
				},
			},
		};
		const file = path.join(tmpRoot, 'text.json');
		await fs.writeFile(file, JSON.stringify(spec));

		const { code } = await codeGen({ docURL: file, output: '' });

		expect(code).toContain('const fd = new FormData()');
		expect(code).toContain('fd.append("name", req["name"])');
		expect(code).toMatch(
			/req\["count"\] &&\s*fd\.append\("count", String\(req\["count"\]\)\)/
		);
		expect(code).toContain('body: fd');
	});

	it('serializes urlencoded arrays, objects, and booleans', async () => {
		const spec = {
			openapi: '3.0.0',
			info: { title: 'Form', version: '1' },
			paths: {
				'/form': {
					post: {
						operationId: 'submitForm',
						requestBody: {
							content: {
								'application/x-www-form-urlencoded': {
									schema: {
										type: 'object',
										required: ['tags'],
										properties: {
											tags: { type: 'array', items: { type: 'string' } },
											meta: { type: 'object' },
											active: { type: 'boolean' },
										},
									},
								},
							},
						},
						responses: { '200': { description: 'ok' } },
					},
				},
			},
		};
		const file = path.join(tmpRoot, 'form.json');
		await fs.writeFile(file, JSON.stringify(spec));

		const { code } = await codeGen({ docURL: file, output: '' });

		expect(code).toContain('const sp = new URLSearchParams()');
		expect(code).toMatch(
			/for \(const item of req\["tags"\]\) \{\s*sp\.append\("tags", String\(item\)\)/
		);
		expect(code).toMatch(
			/if \(req\["meta"\] != null\) \{\s*sp\.append\("meta", JSON\.stringify\(req\["meta"\]\)\)/
		);
		expect(code).toMatch(
			/if \(req\["active"\] != null\) \{\s*sp\.append\("active", String\(req\["active"\]\)\)/
		);
		expect(code).toContain('body: sp');
	});

	it('guards optional files and type-checks under strict mode', async () => {
		const spec = {
			openapi: '3.0.0',
			info: { title: 'Upload', version: '1' },
			paths: {
				'/upload': {
					post: {
						operationId: 'uploadOptional',
						requestBody: {
							content: {
								'multipart/form-data': {
									schema: {
										type: 'object',
										required: ['name'],
										properties: {
											name: { type: 'string' },
											note: { type: 'string' },
											file: { type: 'string', format: 'binary' },
											files: {
												type: 'array',
												items: { type: 'string', format: 'binary' },
											},
										},
									},
								},
							},
						},
						responses: { '200': { description: 'ok' } },
					},
				},
			},
		};
		const specFile = path.join(tmpRoot, 'optional.json');
		await fs.writeFile(specFile, JSON.stringify(spec));
		const output = path.join(tmpRoot, 'optional.ts');

		await codeGen({ docURL: specFile, output });

		const code = await fs.readFile(output, 'utf8');
		expect(code).toContain('fd.append("name", req["name"])');
		expect(code).toMatch(
			/req\["note"\] &&\s*fd\.append\("note", req\["note"\]\)/
		);
		expect(code).toMatch(
			/req\["file"\] &&\s*fd\.append\("file", req\["file"\]\)/
		);
		expect(code).toMatch(
			/if \(req\["files"\] != null\) \{\s*for \(const file of req\["files"\]\)/
		);

		await execFileAsync('./node_modules/.bin/tsc', [
			'--noEmit',
			'--strict',
			'--skipLibCheck',
			output,
		]);
	});
});
