import { describe, expect, it } from 'vitest';
import { V2 } from '../src/openapi/V2.js';
import { V3_1 } from '../src/openapi/V3_1.js';

/**
 * Direct provider coverage for paths the shared generation tests never reach:
 * path-level $refs, parameter/$ref enum handling, referenced responses, and
 * empty response maps.
 */

type Param = { name: string; schema: { type?: string; items?: unknown } };
type Api = {
	responses: Array<{ type: string }>;
	responseTypes: Record<string, unknown>;
	parameters: Param[];
};
type InitResult = {
	apis: Record<string, Api[]>;
	responses: Record<string, Array<{ schema?: unknown }>>;
	schemas: Record<
		string,
		{
			anyOf?: Array<{ ref?: string }>;
			oneOf?: Array<{ ref?: string }>;
			items?: unknown;
			type?: unknown;
		}
	>;
	parameters: Record<string, { schema?: { type?: string } }>;
};

const initV2 = (doc: unknown) =>
	new V2(doc as never).init() as unknown as InitResult;
const initV31 = (doc: unknown) =>
	new V3_1(doc as never).init() as unknown as InitResult;

describe('V2 provider', () => {
	it('resolves path refs, parameter enums, response refs, and empty responses', () => {
		const doc = {
			swagger: '2.0',
			info: { title: 't', version: '1' },
			paths: {
				'/alias': { $ref: '#/paths/~1real' },
				'/real': {
					get: {
						operationId: 'getReal',
						parameters: [
							{ $ref: '#/parameters/Color' },
							{ $ref: '#/parameters/Ids' },
						],
						responses: {},
					},
				},
			},
			definitions: {
				Real: { type: 'object', properties: { id: { type: 'string' } } },
				Combo: {
					type: 'object',
					anyOf: [{ $ref: '#/definitions/Real' }],
					oneOf: [{ $ref: '#/definitions/Real' }],
				},
				List: { type: 'array' },
			},
			parameters: {
				Color: {
					name: 'color',
					in: 'query',
					type: 'string',
					enum: ['red', 'blue'],
				},
				Ids: {
					name: 'ids',
					in: 'query',
					type: 'array',
					items: { type: 'string' },
				},
			},
			responses: {
				Ok: {
					description: 'ok',
					schema: { type: 'object', properties: { id: { type: 'string' } } },
				},
				Alias: { $ref: '#/responses/Ok' },
			},
		};

		const result = initV2(doc);

		// Path ref resolved, and the empty response map defaults to 200.
		expect(result.apis['/alias']).toHaveLength(1);
		expect(result.apis['/alias'][0].responses[0].type).toBe('application/json');
		expect(result.apis['/real'][0].responseTypes['200']).toBeDefined();
		// Parameter enum became a named type; array parameter keeps items.
		expect(
			result.apis['/real'][0].parameters.find((p) => p.name === 'color')?.schema
				.type
		).toMatch(/Color/);
		expect(
			result.apis['/real'][0].parameters.find((p) => p.name === 'ids')?.schema
				.items
		).toEqual({ type: 'string' });
		// Referenced response resolved, and anyOf/oneOf refs are preserved.
		expect(result.responses.Alias[0].schema).toBeDefined();
		expect(result.schemas.Combo.anyOf?.[0].ref).toBe('#/definitions/Real');
		expect(result.schemas.Combo.oneOf?.[0].ref).toBe('#/definitions/Real');
		// Array schema without items hits the undefined-schema fallback.
		expect(result.schemas.List.items).toEqual({ type: 'unknown' });
	});

	it('throws for an unresolved parameter ref', () => {
		const doc = {
			swagger: '2.0',
			info: { title: 't', version: '1' },
			parameters: { Color: { name: 'color', in: 'query', type: 'string' } },
			paths: {
				'/x': {
					get: {
						operationId: 'x',
						parameters: [{ $ref: '#/parameters/Missing' }],
						responses: { '200': { description: 'ok' } },
					},
				},
			},
		};

		expect(() => initV2(doc)).toThrow(/Parameter reference not found/);
	});
});

describe('V3.1 provider', () => {
	it('resolves path refs and handles parameter enums, booleans, and refs', () => {
		const doc = {
			openapi: '3.1.0',
			info: { title: 't', version: '1' },
			components: {
				schemas: {
					Any: true,
					Real: { type: 'object', properties: { id: { type: 'string' } } },
				},
				parameters: {
					Color: {
						name: 'color',
						in: 'query',
						schema: { type: 'string', enum: ['red', 'blue'] },
					},
				},
				responses: {
					Ok: {
						description: 'ok',
						content: {
							'application/json': {
								schema: { $ref: '#/components/schemas/Real' },
							},
						},
					},
				},
				requestBodies: {
					Body: {
						content: { 'application/json': { schema: { type: 'object' } } },
					},
				},
			},
			paths: {
				'/alias': { $ref: '#/paths/~1real' },
				'/real': {
					get: {
						operationId: 'getReal',
						parameters: [
							{ $ref: '#/components/parameters/Color' },
							{
								name: 'pet',
								in: 'query',
								schema: { $ref: '#/components/schemas/Real' },
							},
						],
						requestBody: { $ref: '#/components/requestBodies/Body' },
						responses: { '200': { $ref: '#/components/responses/Ok' } },
					},
				},
			},
		};

		const result = initV31(doc);

		expect(result.apis['/alias']).toHaveLength(1);
		expect(result.schemas.Any.type).toBeUndefined();
		expect(result.parameters.Color.schema?.type).toMatch(/Color/);
		expect(result.responses.Ok[0].schema).toBeDefined();
		expect(result.apis['/real'][0].responseTypes['200']).toBeDefined();
	});

	it('throws when a referenced schema cannot be resolved', () => {
		const doc = {
			openapi: '3.1.0',
			info: { title: 't', version: '1' },
			paths: {
				'/x': {
					get: {
						operationId: 'x',
						parameters: [
							{
								name: 'p',
								in: 'query',
								schema: { $ref: '#/components/schemas/Missing' },
							},
						],
						responses: { '200': { description: 'ok' } },
					},
				},
			},
		};

		expect(() => initV31(doc)).toThrow(/Schema reference not found/);
	});
});
