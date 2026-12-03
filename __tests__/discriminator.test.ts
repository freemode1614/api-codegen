import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { exec as execCb } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { codeGen } from '../src/openapi/index.js';

const exec = promisify(execCb);

const baseSpec = (discriminator?: unknown) => ({
	openapi: '3.0.0',
	info: { title: 'Discriminator', version: '1.0' },
	paths: {
		'/pets': {
			get: {
				operationId: 'listPets',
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
	components: {
		schemas: {
			Cat: {
				type: 'object',
				properties: { petType: { type: 'string' }, meow: { type: 'boolean' } },
			},
			Dog: {
				type: 'object',
				properties: { petType: { type: 'string' }, bark: { type: 'boolean' } },
			},
			Pet: {
				oneOf: [
					{ $ref: '#/components/schemas/Cat' },
					{ $ref: '#/components/schemas/Dog' },
				],
				...(discriminator ? { discriminator } : {}),
			},
		},
	},
});

describe('discriminator mapping', () => {
	let tmpRoot: string;

	beforeEach(async () => {
		tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-disc-'));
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

	it('narrows each oneOf member with its mapping value', async () => {
		const code = await generate(
			baseSpec({
				propertyName: 'petType',
				mapping: {
					cat: '#/components/schemas/Cat',
					dog: '#/components/schemas/Dog',
				},
			})
		);

		expect(code).toMatch(/Cat & \{\s*petType: "cat";?\s*\}/);
		expect(code).toMatch(/Dog & \{\s*petType: "dog";?\s*\}/);
	});

	it('keeps a plain union without a mapping', async () => {
		const code = await generate(baseSpec({ propertyName: 'petType' }));
		expect(code).toMatch(/export type Pet = Cat \| Dog/);
	});

	it('leaves unmapped members untouched', async () => {
		const code = await generate(
			baseSpec({
				propertyName: 'petType',
				mapping: { cat: '#/components/schemas/Cat' },
			})
		);

		expect(code).toContain('Cat &');
		expect(code).not.toContain('Dog &');
	});

	it('supports OpenAPI 3.1 discriminator objects', async () => {
		const code = await generate({
			...baseSpec({
				propertyName: 'petType',
				mapping: { cat: '#/components/schemas/Cat' },
			}),
			openapi: '3.1.0',
		});

		expect(code).toContain('Cat &');
	});

	it('generates type-checking code', async () => {
		const code = await generate(
			baseSpec({
				propertyName: 'petType',
				mapping: {
					cat: '#/components/schemas/Cat',
					dog: '#/components/schemas/Dog',
				},
			})
		);
		const file = path.join(os.tmpdir(), `apicodegen-disc-${process.pid}.ts`);
		await fs.writeFile(file, code);
		try {
			const { stderr } = await exec(`./node_modules/.bin/tsc ${file} --noEmit`);
			expect(stderr).toBeFalsy();
		} finally {
			await fs.rm(file, { force: true });
		}
	});
});
