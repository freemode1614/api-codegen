import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildAgentDocs } from '../src/openapi/agent-docs.js';
import { codeGen } from '../src/openapi/index.js';
import { buildTools } from '../src/openapi/tools.js';

const specs = {
	'2.0': path.resolve('api-docs/openapi/2.0/json/petstore.json'),
	'3.0': path.resolve('api-docs/openapi/3.0/json/petstore.json'),
	'3.1': path.resolve('api-docs/openapi/3.1/json/petstore.json'),
} as const;

const adaptors = ['fetch', 'axios'] as const;
const errorModes = [undefined, 'throw', 'result'] as const;
const splits = [undefined, 'tag'] as const;

/**
 * Crosses the behavior axes that share the generator: spec version, adaptor,
 * error contract and output layout. Each combination must also produce
 * artifacts that agree with each other.
 */
describe('usage scenario matrix', () => {
	for (const [version, docURL] of Object.entries(specs)) {
		for (const adaptor of adaptors) {
			it(`${version} ${adaptor}: error modes and output layouts`, async () => {
				for (const errorMode of errorModes) {
					for (const splitBy of splits) {
						const result = await codeGen({
							docURL,
							output: '',
							adaptor,
							errorMode,
							splitBy,
						});
						const label = `${errorMode ?? 'default'}/${splitBy ?? 'single'}`;
						const bundle = [
							result.code,
							...Object.values(result.files ?? {}),
						].join('\n');

						expect(result.code.length, label).toBeGreaterThan(0);
						if (adaptor === 'fetch') {
							expect(bundle, label).toContain('fetch(');
						} else {
							expect(bundle, label).toContain('axios');
						}
						if (adaptor === 'fetch' && errorMode === 'throw') {
							expect(bundle, label).toContain('if (!response.ok)');
						}
						if (errorMode === 'result') {
							expect(bundle, label).toContain('ok: true as const');
						}
						if (splitBy === 'tag') {
							const files = Object.entries(result.files ?? {});
							expect(files.length, label).toBeGreaterThan(1);
							for (const [name, content] of files) {
								expect(content.length, `${label}/${name}`).toBeGreaterThan(
									0
								);
							}
						} else {
							expect(result.files, label).toBeUndefined();
						}

						const manifest = result.manifest;
						expect(manifest, label).toBeDefined();
						if (!manifest) continue;
						expect(manifest.operations.length, label).toBeGreaterThan(0);
						expect(
							manifest.operations.every(
								(operation) => operation.operationId.length > 0
							),
							label
						).toBe(true);

						const tools = buildTools(manifest);
						expect(tools.tools.length, label).toBe(
							manifest.operations.length
						);
						for (const tool of tools.tools) {
							expect(tool.inputSchema.type, label).toBe('object');
							expect(tool.name, label).toMatch(/^[A-Za-z0-9_-]+$/);
						}

						const docs = buildAgentDocs(manifest, {
							output: 'api.ts',
							adaptor,
							errorMode,
						});
						expect(docs, label).toContain(
							`Operations: ${manifest.operations.length}`
						);
						expect(docs, label).not.toMatch(/bearer\s+[a-z0-9]/i);
					}
				}
			});
		}
	}
});
