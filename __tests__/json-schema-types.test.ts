import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { codeGen } from '../src/openapi/index.js';

const info = { title: 'Schema types', version: '1.0' };

async function generate(spec: unknown): Promise<string> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-schema-'));
	const specPath = path.join(dir, 'spec.json');
	await fs.writeFile(specPath, JSON.stringify(spec));
	const { code } = await codeGen({ docURL: specPath, output: '' });
	await fs.rm(dir, { recursive: true, force: true });
	return code;
}

describe('OpenAPI 3.1 / JSON Schema type fidelity', () => {
	it('maps type arrays, null, const, and additionalProperties', async () => {
		const code = await generate({
			openapi: '3.1.0',
			info,
			paths: {},
			components: {
				schemas: {
					NullableString: { type: ['string', 'null'] },
					MultiType: { type: ['string', 'number'] },
					ConstString: { const: 'fixed' },
					ConstNumber: { const: 42 },
					ConstBool: { const: true },
					ExtraProps: {
						type: 'object',
						properties: { id: { type: 'string' } },
						additionalProperties: true,
					},
					TypedExtra: {
						type: 'object',
						additionalProperties: { type: 'number' },
					},
					NullableArray: {
						type: ['array', 'null'],
						items: { type: 'string' },
					},
				},
			},
		});

		expect(code).toContain('export type NullableString = string | null;');
		expect(code).toContain('export type MultiType = string | number;');
		expect(code).toContain('export type ConstString = "fixed";');
		expect(code).toContain('export type ConstNumber = 42;');
		expect(code).toContain('export type ConstBool = true;');
		expect(code).toContain('Record<string, unknown>');
		expect(code).toContain('Record<string, number>');
		expect(code).toContain('export type NullableArray = string[] | null;');
	});
});

describe('OpenAPI 3.0 nullable', () => {
	it('emits null unions for nullable properties', async () => {
		const code = await generate({
			openapi: '3.0.0',
			info,
			paths: {},
			components: {
				schemas: {
					User: {
						type: 'object',
						properties: {
							name: { type: 'string', nullable: true },
							age: { type: 'integer', nullable: true },
						},
					},
				},
			},
		});

		expect(code).toContain('name?: string | null;');
		expect(code).toContain('age?: number | null;');
	});
});
