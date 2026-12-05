import path from 'node:path';
import fs from 'fs-extra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ApicodegenConfig, ResolvedConfig } from '../src/core/config.js';
import {
	configToCLIOptions,
	loadConfig,
	loadConfigs,
	mergeConfigs,
	toProviderOptions,
	validateConfig,
	validateConfigShape,
} from '../src/core/config.js';

const TEST_DIR = path.join(process.cwd(), '.test-temp-config');

describe('config', () => {
	beforeEach(async () => {
		await fs.ensureDir(TEST_DIR);
		process.env = {};
	});

	afterEach(async () => {
		await fs.remove(TEST_DIR);
	});

	describe('mergeConfigs', () => {
		it('should merge configs with later sources taking priority', () => {
			const base = { spec: '', output: './output.ts' };
			const config1 = { spec: 'spec1' };
			const config2 = { spec: 'spec2', verbose: true };

			const result = mergeConfigs(base, config1, config2);

			expect(result.spec).toBe('spec2');
			expect(result.verbose).toBe(true);
			expect(result.output).toBe('./output.ts');
		});

		it('should not override with undefined values', () => {
			const base = { spec: 'base', output: 'output', verbose: true };
			const override = { spec: undefined, verbose: undefined };

			const result = mergeConfigs(base, override);

			expect(result.spec).toBe('base');
			expect(result.verbose).toBe(true);
		});

		it('should handle empty sources', () => {
			const base = { spec: 'base', output: 'output.ts' };

			const result = mergeConfigs(base, undefined, {}, undefined);

			expect(result.spec).toBe('base');
		});
	});

	describe('validateConfig', () => {
		it('should pass for valid config with spec', () => {
			const config: Partial<ApicodegenConfig> = { spec: './openapi.json' };

			const isValid = validateConfig(config);

			expect(isValid).toBe(true);
		});

		it('should throw for missing spec', () => {
			const config: Partial<ApicodegenConfig> = { output: './out.ts' };

			expect(() => validateConfig(config)).toThrow(
				'Missing required field: spec'
			);
		});

		it('should throw for empty spec', () => {
			const config: Partial<ApicodegenConfig> = { spec: '' };

			expect(() => validateConfig(config)).toThrow(
				'Missing required field: spec'
			);
		});
	});

	describe('loadConfig', () => {
		it('should load from JSON config file', async () => {
			const configPath = path.join(TEST_DIR, 'apicodegen.json');
			await fs.writeJson(configPath, {
				spec: './openapi.json',
				output: './generated/api.ts',
				adaptor: 'fetch',
				baseURL: 'https://api.example.com',
			});

			const result = await loadConfig({
				configFile: configPath,
				cwd: TEST_DIR,
			});

			expect(result.spec).toBe('./openapi.json');
			expect(result.output).toBe('./generated/api.ts');
			expect(result.adaptor).toBe('fetch');
			expect(result.baseURL).toBe('https://api.example.com');
		});

		it('should load from .apicodegenrc config file', async () => {
			const configPath = path.join(TEST_DIR, '.apicodegenrc');
			await fs.writeJson(configPath, {
				spec: './spec.json',
				verbose: true,
			});

			const result = await loadConfig({
				cwd: TEST_DIR,
			});

			expect(result.spec).toBe('./spec.json');
			expect(result.verbose).toBe(true);
		});

		it('should load from apicodegen.config.json in cwd', async () => {
			const configPath = path.join(TEST_DIR, 'apicodegen.config.json');
			await fs.writeJson(configPath, {
				spec: './my-spec.json',
			});

			const result = await loadConfig({
				cwd: TEST_DIR,
			});

			expect(result.spec).toBe('./my-spec.json');
		});

		it('should load from package.json apicodegen field', async () => {
			const pkgPath = path.join(TEST_DIR, 'package.json');
			await fs.writeJson(pkgPath, {
				name: 'test-project',
				apicodegen: {
					spec: './pkg-spec.json',
					output: './out.ts',
				},
			});

			const result = await loadConfig({
				cwd: TEST_DIR,
			});

			expect(result.spec).toBe('./pkg-spec.json');
			expect(result.output).toBe('./out.ts');
		});

		it('should load from environment variables', async () => {
			process.env.APICODEGEN_SPEC = './env-spec.json';
			process.env.APICODEGEN_OUTPUT = './env-out.ts';
			process.env.APICODEGEN_BASE_URL = 'https://env.example.com';
			process.env.APICODEGEN_VERBOSE = 'true';
			process.env.APICODEGEN_ADAPTOR = 'axios';
			process.env.APICODEGEN_ERROR_MODE = 'result';
			process.env.APICODEGEN_SPLIT_BY = 'tag';

			const result = await loadConfig({
				cwd: TEST_DIR,
			});

			expect(result.spec).toBe('./env-spec.json');
			expect(result.output).toBe('./env-out.ts');
			expect(result.baseURL).toBe('https://env.example.com');
			expect(result.verbose).toBe(true);
			expect(result.adaptor).toBe('axios');
			expect(result.errorMode).toBe('result');
			expect(result.splitBy).toBe('tag');
		});

		it('ignores invalid error modes from the environment', async () => {
			process.env.APICODEGEN_SPEC = './env-spec.json';
			process.env.APICODEGEN_ERROR_MODE = 'explode';

			const result = await loadConfig({
				cwd: TEST_DIR,
			});

			expect(result.errorMode).toBeUndefined();
		});

		it('should prioritize CLI options over env vars and file', async () => {
			const configPath = path.join(TEST_DIR, 'file-config.json');
			await fs.writeJson(configPath, {
				spec: './file-spec.json',
				output: './file-out.ts',
				verbose: false,
			});

			process.env.APICODEGEN_SPEC = './env-spec.json';
			process.env.APICODEGEN_VERBOSE = 'true';

			const result = await loadConfig({
				configFile: configPath,
				cwd: TEST_DIR,
				cliOptions: {
					spec: './cli-spec.json',
					verbose: true, // CLI sets verbose: true, overriding file
				},
			});

			expect(result.spec).toBe('./cli-spec.json');
			expect(result.output).toBe('./file-out.ts');
			expect(result.verbose).toBe(true); // CLI overrides env and file
		});

		it('should handle boolean env var conversion', async () => {
			process.env.APICODEGEN_WATCH = '1';
			process.env.APICODEGEN_TYPE_CHECK = 'true';
			process.env.APICODEGEN_CHECK = 'yes';

			const result = await loadConfig({
				cwd: TEST_DIR,
				cliOptions: { spec: './spec.json' },
			});

			expect(result.watch).toBe(true);
			expect(result.typeCheck).toBe(true);
			expect(result.check).toBe(true);
		});

		it('should throw for missing spec', async () => {
			await expect(
				loadConfig({
					cwd: TEST_DIR,
					cliOptions: {},
				})
			).rejects.toThrow('Missing required field: spec');
		});

		it('should find apicodegen.config.js (ESM)', async () => {
			const configPath = path.join(TEST_DIR, 'apicodegen.config.js');
			await fs.writeFile(
				configPath,
				`export default {
					spec: './js-spec.json',
					output: './js-out.ts'
				};`
			);

			const result = await loadConfig({
				cwd: TEST_DIR,
			});

			expect(result.spec).toBe('./js-spec.json');
		});

		it('should use default values', async () => {
			const result = await loadConfig({
				cwd: TEST_DIR,
				cliOptions: { spec: './spec.json' },
			});

			expect(result.output).toBe('./output.ts');
			expect(result.adaptor).toBeUndefined();
			expect(result.baseURL).toBeUndefined();
		});

		it('should include configFilePath in result', async () => {
			const configPath = path.join(TEST_DIR, 'test-config.json');
			await fs.writeJson(configPath, { spec: './spec.json' });

			const result = await loadConfig({
				configFile: configPath,
				cwd: TEST_DIR,
			});

			expect(result.configFilePath).toBe(configPath);
		});

		it('should use name option for result name', async () => {
			await fs.writeJson(path.join(TEST_DIR, 'config.json'), {
				spec: './spec.json',
			});

			const result = await loadConfig({
				configFile: path.join(TEST_DIR, 'config.json'),
				cwd: TEST_DIR,
				name: 'my-custom-name',
			});

			expect(result.name).toBe('my-custom-name');
		});

		it('should fall back to baseURL for name when no name provided', async () => {
			await fs.writeJson(path.join(TEST_DIR, 'config.json'), {
				spec: './spec.json',
				baseURL: 'https://fallback.example.com',
			});

			const result = await loadConfig({
				configFile: path.join(TEST_DIR, 'config.json'),
				cwd: TEST_DIR,
			});

			expect(result.name).toBe('https://fallback.example.com');
		});

		it('should handle requestOptions', async () => {
			await fs.writeJson(path.join(TEST_DIR, 'config.json'), {
				spec: './spec.json',
				requestOptions: {
					method: 'POST',
					headers: { Authorization: 'Bearer token' },
				},
			});

			const result = await loadConfig({
				configFile: path.join(TEST_DIR, 'config.json'),
				cwd: TEST_DIR,
			});

			expect(result.requestOptions).toEqual({
				method: 'POST',
				headers: { Authorization: 'Bearer token' },
			});
		});
	});

	describe('toProviderOptions', () => {
		it('should convert config to provider options format', () => {
			const config: ResolvedConfig = {
				spec: './spec.json',
				output: './out.ts',
				name: 'test',
				adaptor: 'axios',
				baseURL: 'https://api.example.com',
				verbose: true,
				importClientSource: 'import { custom } from "./client"',
				requestOptions: { method: 'GET' },
				errorMode: 'throw',
				includeTags: ['pets'],
				excludePaths: ['/admin'],
			};

			const result = toProviderOptions(config);

			expect(result).toEqual({
				docURL: './spec.json',
				output: './out.ts',
				adaptor: 'axios',
				baseURL: 'https://api.example.com',
				verbose: true,
				importClientSource: 'import { custom } from "./client"',
				requestOptions: { method: 'GET' },
				errorMode: 'throw',
				includeTags: ['pets'],
				excludePaths: ['/admin'],
			});
		});

		it('should handle minimal config', () => {
			const config: ResolvedConfig = {
				spec: './spec.json',
				output: './out.ts',
				name: 'test',
			};

			const result = toProviderOptions(config);

			expect(result.docURL).toBe('./spec.json');
			expect(result.output).toBe('./out.ts');
			expect(result.adaptor).toBeUndefined();
			expect(result.baseURL).toBeUndefined();
			expect(result.verbose).toBeUndefined();
		});
	});

	describe('config file priority', () => {
		it('should prioritize apicodegen.config.json over .apicodegenrc', async () => {
			await fs.writeJson(path.join(TEST_DIR, 'apicodegen.config.json'), {
				spec: './config-spec.json',
			});
			await fs.writeJson(path.join(TEST_DIR, '.apicodegenrc'), {
				spec: './rc-spec.json',
			});

			const result = await loadConfig({ cwd: TEST_DIR });

			expect(result.spec).toBe('./config-spec.json');
		});

		it('should prioritize package.json apicodegen object over env', async () => {
			process.env.APICODEGEN_SPEC = './env-spec.json';

			await fs.writeJson(path.join(TEST_DIR, 'package.json'), {
				apicodegen: { spec: './pkg-spec.json' },
			});

			const result = await loadConfig({ cwd: TEST_DIR });

			expect(result.spec).toBe('./pkg-spec.json');
		});
	});

	describe('configToCLIOptions', () => {
		it('returns an empty object when config has no recognized fields', () => {
			const result = configToCLIOptions({} as ApicodegenConfig);
			expect(result).toEqual({});
		});

		it('forwards spec, output, adaptor, errorMode, splitBy, baseURL, verbose', () => {
			const result = configToCLIOptions({
				spec: './spec.json',
				output: './out.ts',
				adaptor: 'fetch',
				errorMode: 'result',
				splitBy: 'tag',
				baseURL: 'https://api.example.com',
				verbose: true,
			} as ApicodegenConfig);
			expect(result).toEqual({
				spec: './spec.json',
				output: './out.ts',
				adaptor: 'fetch',
				errorMode: 'result',
				splitBy: 'tag',
				baseURL: 'https://api.example.com',
				verbose: true,
			});
		});

		it('keeps an explicit empty baseURL so it can disable inference', () => {
			const result = configToCLIOptions({
				spec: './spec.json',
				output: './out.ts',
				baseURL: '',
			} as ApicodegenConfig);
			expect(result.baseURL).toBe('');
		});

		it('forwards watch=true but not watch=false', () => {
			const on = configToCLIOptions({
				watch: true,
				typeCheck: true,
				check: true,
			} as ApicodegenConfig);
			const off = configToCLIOptions({ watch: false } as ApicodegenConfig);
			expect(on.watch).toBe(true);
			expect(on.typeCheck).toBe(true);
			expect(on.check).toBe(true);
			expect('watch' in off).toBe(false);
		});

		it('forwards importClientSource when present', () => {
			const result = configToCLIOptions({
				spec: './s.json',
				output: './o.ts',
				importClientSource: './custom-client.ts',
			} as ApicodegenConfig);
			expect(result.importClientSource).toBe('./custom-client.ts');
		});

		it('omits falsy fields (false, empty string, undefined)', () => {
			const result = configToCLIOptions({
				spec: '',
				output: '',
				adaptor: undefined,
				baseURL: undefined,
				verbose: false,
				watch: undefined,
			} as unknown as ApicodegenConfig);
			expect(result).toEqual({});
		});
	});

	describe('multi-spec and TypeScript configs', () => {
		it('loads apicodegen.config.ts via native type stripping', async () => {
			await fs.writeFile(
				path.join(TEST_DIR, 'apicodegen.config.ts'),
				"export default { spec: './ts-spec.json', output: './ts-out.ts' };\n"
			);

			const config = await loadConfig({ cwd: TEST_DIR });

			expect(config.spec).toBe('./ts-spec.json');
			expect(config.output).toBe('./ts-out.ts');
		});

		it('loads every entry from a specs array and inherits top-level defaults', async () => {
			await fs.writeJson(path.join(TEST_DIR, 'apicodegen.config.json'), {
				output: './shared.ts',
				specs: [
					{ spec: './a.json' },
					{ spec: './b.json', name: 'second', output: './b.ts' },
				],
			});

			const configs = await loadConfigs({ cwd: TEST_DIR });

			expect(configs).toHaveLength(2);
			expect(configs[0]).toMatchObject({
				spec: './a.json',
				output: './shared.ts',
				name: './a.json',
			});
			expect(configs[1]).toMatchObject({
				spec: './b.json',
				output: './b.ts',
				name: 'second',
			});
		});

		it('ignores --spec/--output overrides when a config defines multiple specs', async () => {
			await fs.writeJson(path.join(TEST_DIR, 'apicodegen.config.json'), {
				specs: [{ spec: './a.json' }, { spec: './b.json' }],
			});

			const configs = await loadConfigs({
				cwd: TEST_DIR,
				cliOptions: { spec: './cli.json', output: './cli.ts', verbose: true },
			});

			expect(configs.map((c) => c.spec)).toEqual(['./a.json', './b.json']);
			expect(configs.every((c) => c.verbose)).toBe(true);
		});
	});

	describe('validateConfigShape', () => {
		it('rejects wrong field types with the field name', () => {
			expect(() =>
				validateConfigShape({ spec: 1 } as unknown as Partial<ApicodegenConfig>)
			).toThrow(/spec/);
			expect(() =>
				validateConfigShape({
					spec: 'x',
					splitBy: 'path',
				} as unknown as Partial<ApicodegenConfig>)
			).toThrow(/splitBy/);
			expect(() =>
				validateConfigShape({
					spec: 'x',
					adaptor: 'curl',
				} as unknown as Partial<ApicodegenConfig>)
			).toThrow(/adaptor/);
		});

		it('rejects invalid output, boolean, errorMode, and requestOptions fields', () => {
			expect(() =>
				validateConfigShape({
					spec: 'x',
					output: 1,
				} as unknown as Partial<ApicodegenConfig>)
			).toThrow(/output/);
			expect(() =>
				validateConfigShape({
					spec: 'x',
					verbose: 'yes',
				} as unknown as Partial<ApicodegenConfig>)
			).toThrow(/verbose/);
			expect(() =>
				validateConfigShape({
					spec: 'x',
					errorMode: 'ignore',
				} as unknown as Partial<ApicodegenConfig>)
			).toThrow(/errorMode/);
			expect(() =>
				validateConfigShape({
					spec: 'x',
					requestOptions: [],
				} as unknown as Partial<ApicodegenConfig>)
			).toThrow(/requestOptions/);
			expect(() =>
				validateConfigShape({
					spec: 'x',
					includeTags: 'pets',
				} as unknown as Partial<ApicodegenConfig>)
			).toThrow(/includeTags/);
			expect(() =>
				validateConfigShape({
					spec: 'x',
					excludePaths: [1],
				} as unknown as Partial<ApicodegenConfig>)
			).toThrow(/excludePaths/);
		});
	});

	describe('loadConfig edge cases', () => {
		it('surfaces a descriptive error when config file cannot be parsed', async () => {
			await fs.writeFile(
				path.join(TEST_DIR, 'apicodegen.config.json'),
				'{ this is not valid JSON'
			);
			await expect(loadConfig({ name: 'bad', cwd: TEST_DIR })).rejects.toThrow(
				/Failed to load config/
			);
		});

		it('ignores package.json apicodegen when it is an object (handled by inline-config path, not findConfigFile)', async () => {
			// findConfigFile only treats string `apicodegen` as a config path;
			// object form is handled by loadConfig's inline-config branch separately.
			process.env.APICODEGEN_SPEC = './env-spec.json';

			await fs.writeJson(path.join(TEST_DIR, 'package.json'), {
				apicodegen: { spec: './pkg-spec-object.json' },
			});

			const result = await loadConfig({ cwd: TEST_DIR });
			// Inline object config takes effect here (different branch from L170).
			expect(result.spec).toBe('./pkg-spec-object.json');
		});
	});
});
