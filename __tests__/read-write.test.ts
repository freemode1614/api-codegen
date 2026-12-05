import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { codeGen } from '../src/openapi/index.js';

function petSpec(schema: Record<string, unknown>) {
	return {
		openapi: '3.0.0',
		info: { title: 'rw', version: '1' },
		paths: {
			'/pets': {
				post: {
					operationId: 'createPet',
					requestBody: {
						content: {
							'application/json': {
								schema: { $ref: '#/components/schemas/Pet' },
							},
						},
					},
					responses: {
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
		components: { schemas: { Pet: schema } },
	};
}

describe('readOnly / writeOnly type split', () => {
	let tmpRoot: string;

	beforeEach(async () => {
		tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-rw-'));
	});

	afterEach(async () => {
		await fs.rm(tmpRoot, { recursive: true, force: true });
	});

	async function generate(spec: unknown): Promise<string> {
		const file = path.join(tmpRoot, 'spec.json');
		await fs.writeFile(file, JSON.stringify(spec));
		const { code } = await codeGen({ docURL: file, output: '' });
		return code;
	}

	it('drops readOnly from requests and writeOnly from responses', async () => {
		const code = await generate(
			petSpec({
				type: 'object',
				required: ['id', 'name'],
				properties: {
					id: { type: 'integer', readOnly: true },
					name: { type: 'string' },
					secret: { type: 'string', writeOnly: true },
				},
			})
		);

		expect(code).toContain('export type Pet = {');
		expect(code).toMatch(/export type PetInput = \{\s*name: string;\s*secret\?: string;/);
		expect(code).toMatch(/export type PetOutput = \{\s*id: number;\s*name: string;/);

		// Request body excludes readOnly `id`, keeps writeOnly `secret`.
		expect(code).toMatch(/req: \{\s*name: string;\s*secret\?: string;/);
		// Response is typed with the output variant.
		expect(code).toContain('as PetOutput');
	});

	it('follows nested references into the variants', async () => {
		const code = await generate({
			...petSpec({
				type: 'object',
				properties: {
					id: { type: 'integer', readOnly: true },
					name: { type: 'string' },
				},
			}),
			components: {
				schemas: {
					Pet: {
						type: 'object',
						properties: {
							id: { type: 'integer', readOnly: true },
							name: { type: 'string' },
							secret: { type: 'string', writeOnly: true },
						},
					},
					Owner: {
						type: 'object',
						properties: {
							pet: { $ref: '#/components/schemas/Pet' },
						},
					},
				},
			},
			paths: {
				'/owners': {
					post: {
						operationId: 'createOwner',
						requestBody: {
							content: {
								'application/json': {
									schema: { $ref: '#/components/schemas/Owner' },
								},
							},
						},
						responses: {
							'200': {
								description: 'ok',
								content: {
									'application/json': {
										schema: { $ref: '#/components/schemas/Owner' },
									},
								},
							},
						},
					},
				},
			},
		});

		expect(code).toMatch(/export type OwnerInput = \{\s*pet\?: PetInput;/);
		expect(code).toMatch(/export type OwnerOutput = \{\s*pet\?: PetOutput;/);
	});
});
