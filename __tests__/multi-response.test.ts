import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { codeGen } from '../src/openapi/index.js';

const spec = {
	openapi: '3.0.0',
	info: { title: 'Responses', version: '1.0' },
	paths: {
		'/pets': {
			get: {
				operationId: 'listPets',
				responses: {
					'404': {
						description: 'missing',
						content: {
							'application/json': {
								schema: { $ref: '#/components/schemas/Error' },
							},
						},
					},
					'200': {
						description: 'ok',
						content: {
							'application/json': {
								schema: { $ref: '#/components/schemas/Pet' },
							},
						},
					},
				},
			},
		},
	},
	components: {
		schemas: {
			Pet: { type: 'object', properties: { name: { type: 'string' } } },
			Error: { type: 'object', properties: { message: { type: 'string' } } },
		},
	},
};

describe('multi-response modelling', () => {
	it('emits a response map and still returns the 2xx type', async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-resp-'));
		const specPath = path.join(dir, 'spec.json');
		await fs.writeFile(specPath, JSON.stringify(spec));
		const { code } = await codeGen({ docURL: specPath, output: '' });
		await fs.rm(dir, { recursive: true, force: true });

		expect(code).toMatch(/export type \w+Responses = \{/);
		expect(code).toContain('"404": Error;');
		expect(code).toContain('"200": Pet;');
		// The 2xx schema wins even though 404 is declared first.
		expect(code).toContain('as Pet');
		expect(code).not.toContain('as Error');
	});

	it('falls back to the first declared response when there is no 2xx', async () => {
		const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-resp-'));
		const specPath = path.join(dir, 'spec.json');
		await fs.writeFile(
			specPath,
			JSON.stringify({
				openapi: '3.0.0',
				info: { title: 'Responses', version: '1.0' },
				paths: {
					'/pets': {
						get: {
							operationId: 'listPets',
							responses: {
								'404': {
									description: 'missing',
									content: {
										'application/json': {
											schema: { $ref: '#/components/schemas/Error' },
										},
									},
								},
							},
						},
					},
				},
				components: spec.components,
			})
		);
		const { code } = await codeGen({ docURL: specPath, output: '' });
		await fs.rm(dir, { recursive: true, force: true });

		expect(code).toContain('as Error');
	});
});
