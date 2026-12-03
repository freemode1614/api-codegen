import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse as parseYaml } from 'yaml';

vi.mock('undici', async () => {
	const actual = await vi.importActual<typeof import('undici')>('undici');
	return {
		...actual,
		request: vi.fn(),
	};
});

import { request } from 'undici';
import { Base } from '../src/core/base/Base.js';
import { ApicodegenError } from '../src/core/errors.js';
import { codeGen } from '../src/openapi/index.js';

const mockedRequest = vi.mocked(request);

const specYaml = `
openapi: 3.0.0
info:
  title: YAML API
  version: '1.0'
paths:
  /pets/{id}:
    get:
      operationId: getPet
      parameters:
        - name: id
          in: path
          required: true
          schema:
            type: string
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema:
                type: object
                properties:
                  name:
                    type: string
`;

describe('YAML specs', () => {
	let tmpRoot: string;

	beforeEach(async () => {
		tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-yaml-'));
		mockedRequest.mockReset();
	});

	afterEach(async () => {
		await fs.rm(tmpRoot, { recursive: true, force: true });
		mockedRequest.mockReset();
	});

	it('parses JSON and YAML through the shared parser', () => {
		expect(Base.parseDoc('{"a":1}', 'inline')).toEqual({ a: 1 });
		expect(Base.parseDoc('a: 1\n', 'inline')).toEqual({ a: 1 });
	});

	it('throws E_SPEC_PARSE_FAILED for invalid input', () => {
		const error = (() => {
			try {
				Base.parseDoc('{ not: valid: yaml', 'bad.yaml');
			} catch (caught) {
				return caught;
			}
		})();

		expect(error).toBeInstanceOf(ApicodegenError);
		expect(error).toMatchObject({
			code: 'E_SPEC_PARSE_FAILED',
			location: 'bad.yaml',
		});
	});

	it('rejects empty or scalar documents', () => {
		for (const raw of ['', 'null', '42']) {
			expect(() => Base.parseDoc(raw, 'scalar.yaml')).toThrow(ApicodegenError);
		}
	});

	it('generates the same code from a local YAML file as from JSON', async () => {
		const yamlPath = path.join(tmpRoot, 'spec.yaml');
		const jsonPath = path.join(tmpRoot, 'spec.json');
		await fs.writeFile(yamlPath, specYaml);
		await fs.writeFile(jsonPath, JSON.stringify(parseYaml(specYaml)));

		const fromYaml = await codeGen({ docURL: yamlPath, output: '' });
		const fromJson = await codeGen({ docURL: jsonPath, output: '' });

		expect(fromYaml.code).toBe(fromJson.code);
		expect(fromYaml.code).toContain('export async function getPet');
	});

	it('parses every YAML fixture in api-docs like its JSON twin', async () => {
		type SpecShape = {
			openapi?: string;
			swagger?: string;
			paths?: Record<string, unknown>;
		};
		const root = path.join(process.cwd(), 'api-docs/openapi');
		let checked = 0;

		for (const [yamlDir, jsonDir] of [
			['2.0/yaml', '2.0/json'],
			['3.0/yaml', '3.0/json'],
			['3.1/yaml', '3.1/json'],
		]) {
			for (const file of await fs.readdir(path.join(root, yamlDir))) {
				const jsonPath = path.join(
					root,
					jsonDir,
					file.replace(/\.ya?ml$/, '.json')
				);
				const jsonExists = await fs
					.access(jsonPath)
					.then(() => true)
					.catch(() => false);
				if (!jsonExists) continue;

				const yamlPath = path.join(root, yamlDir, file);
				const fromYaml = Base.parseDoc<SpecShape>(
					await fs.readFile(yamlPath, 'utf8'),
					yamlPath
				);
				const fromJson = Base.parseDoc<SpecShape>(
					await fs.readFile(jsonPath, 'utf8'),
					jsonPath
				);

				expect(fromYaml.openapi ?? fromYaml.swagger).toEqual(
					fromJson.openapi ?? fromJson.swagger
				);
				expect(Object.keys(fromYaml.paths ?? {}).sort()).toEqual(
					Object.keys(fromJson.paths ?? {}).sort()
				);
				checked++;
			}
		}

		expect(checked).toBeGreaterThan(30);
	});

	it('generates code from every YAML fixture', async () => {
		const root = path.join(process.cwd(), 'api-docs/openapi');
		let checked = 0;

		for (const yamlDir of ['2.0/yaml', '3.0/yaml', '3.1/yaml']) {
			for (const file of await fs.readdir(path.join(root, yamlDir))) {
				const yamlPath = path.join(root, yamlDir, file);
				const result = await codeGen({ docURL: yamlPath, output: '' });
				expect(result.code.length).toBeGreaterThan(0);
				checked++;
			}
		}

		expect(checked).toBeGreaterThan(30);
	}, 60_000);

	it('parses YAML fetched over HTTP', async () => {
		mockedRequest.mockResolvedValue({
			statusCode: 200,
			body: { text: vi.fn().mockResolvedValue(specYaml) },
		} as never);

		const result = await codeGen({
			docURL: 'https://example.com/spec.yaml',
			output: '',
		});

		expect(result.code).toContain('export async function getPet');
	});
});
