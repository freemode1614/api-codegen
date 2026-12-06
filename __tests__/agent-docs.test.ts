import { describe, expect, it } from 'vitest';
import { buildAgentDocs } from '../src/openapi/agent-docs.js';
import type { ApiManifest } from '../src/openapi/manifest.js';

const manifest: ApiManifest = {
	manifestVersion: 1,
	generatorVersion: '1.2.3',
	schemas: {},
	enums: {},
	operations: [
		{
			operationId: 'listPets',
			method: 'get',
			path: '/pets',
			tags: [],
			parameters: [],
			requestBody: [],
			responses: [],
			security: [{}],
		},
	],
};

describe('buildAgentDocs', () => {
	it('documents throw mode, axios and a missing base URL', () => {
		const docs = buildAgentDocs(manifest, {
			output: 'api.ts',
			adaptor: 'axios',
			errorMode: 'throw',
		});

		expect(docs).toContain('Base URL: none (paths stay relative)');
		expect(docs).toContain('Adaptor: `axios`');
		expect(docs).toContain('`throw` — non-2xx rejects');
		expect(docs).toContain('Declared schemes: none');
		expect(docs).toContain('| `listPets` | GET | `/pets` | none |');
	});

	it('documents result mode', () => {
		const docs = buildAgentDocs(manifest, {
			output: 'api.ts',
			errorMode: 'result',
		});

		expect(docs).toContain('`result` — non-2xx resolves');
	});
});
