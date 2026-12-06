import { describe, expect, it } from 'vitest';
import type { ApiManifest } from '../src/openapi/manifest.js';
import { buildTools } from '../src/openapi/tools.js';

const manifest: ApiManifest = {
	manifestVersion: 1,
	generatorVersion: '1.2.3',
	baseURL: 'https://example.com',
	enums: {},
	schemas: {
		Node: {
			type: 'object',
			properties: { next: { $ref: '#/schemas/Node' } },
		},
	},
	operations: [
		{
			operationId: 'same id',
			method: 'post',
			path: '/nodes',
			tags: [],
			parameters: [
				{ name: 'body', in: 'query', required: false, type: 'string' },
				{ name: 'body', in: 'query', required: false, type: 'string' },
			],
			requestBody: [
				{
					mediaType: 'application/json',
					type: 'Node',
					schema: { $ref: '#/schemas/Node' },
				},
			],
			responses: [],
			security: [],
		},
		{
			operationId: 'same id',
			method: 'get',
			path: '/nodes',
			tags: [],
			parameters: [],
			requestBody: [],
			responses: [],
			security: [],
		},
	],
};

describe('buildTools', () => {
	it('uniquifies names, avoids body collisions and breaks ref cycles', () => {
		const file = buildTools(manifest);

		expect(file.tools.map((tool) => tool.name)).toEqual(['same_id', 'same_id_2']);
		expect(file.tools[0]?.description).toBe('POST /nodes');
		expect(file.tools[0]?.inputSchema.properties).toMatchObject({
			body: { type: 'string' },
			body_2: { type: 'string' },
			requestBody: {
				type: 'object',
				properties: { next: {} },
			},
		});
	});
});
