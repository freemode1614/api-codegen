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
		expect(code).toMatch(
			/export type PetInput = \{\s*name: string;\s*secret\?: string;/
		);
		expect(code).toMatch(
			/export type PetOutput = \{\s*id: number;\s*name: string;/
		);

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
							pets: {
								type: 'array',
								items: { $ref: '#/components/schemas/Pet' },
							},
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
		expect(code).toMatch(/pets\?: PetInput\[\]/);
		expect(code).toMatch(/pets\?: PetOutput\[\]/);
	});

	it('keeps recursive references on the variant', async () => {
		const code = await generate(
			petSpec({
				type: 'object',
				properties: {
					id: { type: 'integer', readOnly: true },
					name: { type: 'string' },
					parent: { $ref: '#/components/schemas/Pet' },
				},
			})
		);

		expect(code).toMatch(/export type PetInput = \{[^}]*parent\?: PetInput;/);
	});

	it('does not shadow an existing variant name', async () => {
		const spec = petSpec({
			type: 'object',
			properties: {
				id: { type: 'integer', readOnly: true },
				name: { type: 'string' },
			},
		});
		(spec.components.schemas as Record<string, unknown>).PetInput = {
			type: 'object',
			properties: { manual: { type: 'string' } },
		};

		const code = await generate(spec);

		expect(code.match(/export type PetInput/g)).toHaveLength(1);
		expect(code).toMatch(/export type PetInput = \{\s*manual/);
		// The request keeps the original schema when its variant was skipped.
		expect(code).toMatch(/req: \{\s*id\?: number;/);
	});

	it('is a no-op when the document has no readOnly or writeOnly', async () => {
		const code = await generate(
			petSpec({
				type: 'object',
				properties: {
					id: { type: 'integer' },
					name: { type: 'string' },
				},
			})
		);

		expect(code).not.toContain('PetInput');
		expect(code).not.toContain('PetOutput');
	});

	it('works for OpenAPI 3.1 documents', async () => {
		const code = await generate({
			...petSpec({
				type: 'object',
				properties: {
					id: { type: 'integer', readOnly: true },
					name: { type: 'string' },
					secret: { type: 'string', writeOnly: true },
				},
			}),
			openapi: '3.1.0',
		});

		expect(code).toMatch(
			/export type PetInput = \{\s*name\?: string;\s*secret\?: string;/
		);
		expect(code).toMatch(
			/export type PetOutput = \{\s*id\?: number;\s*name\?: string;/
		);
	});

	it('works for Swagger 2.0 definitions and body parameters', async () => {
		const code = await generate({
			swagger: '2.0',
			info: { title: 'rw', version: '1' },
			paths: {
				'/pets': {
					post: {
						operationId: 'createPet',
						parameters: [
							{
								name: 'body',
								in: 'body',
								required: true,
								schema: { $ref: '#/definitions/Pet' },
							},
						],
						responses: {
							'200': {
								description: 'ok',
								schema: { $ref: '#/definitions/Pet' },
							},
						},
					},
				},
			},
			definitions: {
				Pet: {
					type: 'object',
					properties: {
						id: { type: 'integer', readOnly: true },
						name: { type: 'string' },
						secret: { type: 'string', writeOnly: true },
					},
				},
			},
		});

		expect(code).toContain('export type PetInput');
		expect(code).toContain('export type PetOutput');
		expect(code).toMatch(/as PetOutput/);
	});

	it('transforms allOf members', async () => {
		const code = await generate(
			petSpec({
				allOf: [
					{
						type: 'object',
						properties: {
							id: { type: 'integer', readOnly: true },
							name: { type: 'string' },
						},
					},
					{
						type: 'object',
						properties: { secret: { type: 'string', writeOnly: true } },
					},
				],
			})
		);

		expect(code).toContain('export type PetInput');
		expect(code).toContain('export type PetOutput');
	});
});
