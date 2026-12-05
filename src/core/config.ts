import path from 'node:path';
import { pathToFileURL } from 'node:url';
import fs from 'fs-extra';

import type { ErrorMode, FetchDocRequestInit, SplitBy } from './interface.js';
import { Adaptors } from './interface.js';

/**
 * Adaptor type for HTTP client
 */
export type ConfigAdaptor = keyof typeof Adaptors;

/**
 * Shared config interface for CLI and Vite plugin
 */
export interface ApicodegenConfig {
	/** Display name used in logs and multi-spec configs */
	name?: string;
	/** OpenAPI spec file path or URL (required) */
	spec: string;
	/** Output file path */
	output: string;
	/** HTTP client adaptor (fetch|axios) */
	adaptor?: ConfigAdaptor;
	/** Base URL for API endpoints */
	baseURL?: string;
	/** Custom client import source path */
	importClientSource?: string;
	/** Enable verbose logging */
	verbose?: boolean;
	/** Run type check after generation (default: true) */
	typeCheck?: boolean;
	/** Watch for file changes */
	watch?: boolean;
	/** Fail when generated output differs from what is on disk */
	check?: boolean;
	/** Request options for fetching spec */
	requestOptions?: FetchDocRequestInit;
	/** Non-2xx handling for generated clients (throw|result; default: as-is) */
	errorMode?: ErrorMode;
	/** Split output into one file per tag (default: single file) */
	splitBy?: SplitBy;
	/** Keep only operations carrying at least one of these tags */
	includeTags?: string[];
	/** Drop operations carrying any of these tags */
	excludeTags?: string[];
	/** Keep only paths starting with one of these prefixes */
	includePaths?: string[];
	/** Drop paths starting with one of these prefixes */
	excludePaths?: string[];
}

/**
 * Options for loading config
 */
export interface LoadConfigOptions {
	/** Explicit config file path */
	configFile?: string;
	/** Config file directory (defaults to cwd) */
	cwd?: string;
	/** CLI overrides */
	cliOptions?: Partial<ApicodegenConfig>;
	/** Vite plugin options (for name metadata) */
	name?: string;
}

/**
 * Result of config loading
 */
export interface ResolvedConfig extends ApicodegenConfig {
	/** Config file path if loaded from file */
	configFilePath?: string;
	/** Config name for logging */
	name: string;
}

/**
 * Strings considered truthy for boolean env vars (verbose/watch/typeCheck).
 */
const TRUTHY_STRINGS = new Set(['true', '1', 'yes', 'on', 'enable']);

/**
 * Environment variable mappings
 */
const ENV_MAPPINGS: Record<string, keyof ApicodegenConfig> = {
	APICODEGEN_SPEC: 'spec',
	APICODEGEN_OUTPUT: 'output',
	APICODEGEN_BASE_URL: 'baseURL',
	APICODEGEN_ADAPTOR: 'adaptor',
	APICODEGEN_VERBOSE: 'verbose',
	APICODEGEN_WATCH: 'watch',
	APICODEGEN_TYPE_CHECK: 'typeCheck',
	APICODEGEN_CHECK: 'check',
	APICODEGEN_ERROR_MODE: 'errorMode',
	APICODEGEN_SPLIT_BY: 'splitBy',
};

/**
 * Load config from environment variables
 */
function loadFromEnv(): Partial<ApicodegenConfig> {
	const config: Partial<ApicodegenConfig> = {};

	for (const [envKey, configKey] of Object.entries(ENV_MAPPINGS)) {
		const value = process.env[envKey];
		if (value !== undefined) {
			// Convert string to appropriate type
			switch (configKey) {
				case 'verbose':
				case 'watch':
				case 'typeCheck':
				case 'check':
					config[configKey] = TRUTHY_STRINGS.has(value.toLowerCase());
					break;
				case 'adaptor':
					if (Object.values(Adaptors).includes(value as never)) {
						config[configKey] = value as ConfigAdaptor;
					}
					// else: silently ignore invalid adaptor value.
					break;
				case 'errorMode':
					if (value === 'throw' || value === 'result') {
						config.errorMode = value;
					}
					// else: silently ignore invalid error mode.
					break;
				case 'splitBy':
					if (value === 'tag') {
						config.splitBy = value;
					}
					// else: silently ignore invalid split mode.
					break;
				default:
					(config as Record<string, unknown>)[configKey] = value;
			}
		}
	}

	return config;
}

/**
 * Load config from a file
 */
type ConfigFileShape = Partial<ApicodegenConfig> & {
	/** Multiple specs in one config file. */
	specs?: Partial<ApicodegenConfig>[];
};

async function loadFromFile(filePath: string): Promise<ConfigFileShape> {
	const ext = path.extname(filePath).toLowerCase();

	try {
		if (ext === '.json' || ext === '.jsonc') {
			const content = await fs.readFile(filePath, 'utf-8');
			return JSON.parse(content);
		}

		if (ext === '.js' || ext === '.cjs' || ext === '.mjs') {
			const mod = await import(pathToFileURL(filePath).href);
			return mod.default || mod;
		}

		if (ext === '.ts' || ext === '.mts' || ext === '.cts') {
			// Keep accepting plain JSON inside a .ts file, then fall back to
			// Node >= 24's native type stripping. Configs must avoid
			// non-erasable syntax (enums, namespaces, decorators).
			const content = await fs.readFile(filePath, 'utf-8');
			try {
				return JSON.parse(content);
			} catch {
				// Not JSON; import as a TypeScript module.
			}
			const mod = await import(pathToFileURL(filePath).href);
			return mod.default || mod;
		}

		// Try parsing as JSON for unknown extensions
		const content = await fs.readFile(filePath, 'utf-8');
		return JSON.parse(content);
	} catch (error) {
		throw new Error(`Failed to load config from ${filePath}: ${error}`);
	}
}

/**
 * Find config file in project root
 */
async function findConfigFile(cwd: string): Promise<string | null> {
	const configFiles = [
		'apicodegen.config.json',
		'apicodegen.config.js',
		'apicodegen.config.mjs',
		'apicodegen.config.ts',
		'apicodegen.config.mts',
		'.apicodegenrc',
		'.apicodegenrc.json',
		'.apicodegenrc.js',
		'.apicodegenrc.mjs',
		'.apicodegenrc.ts',
	];

	for (const fileName of configFiles) {
		const filePath = path.join(cwd, fileName);
		if (await fs.pathExists(filePath)) {
			return filePath;
		}
	}

	// Also check package.json for apicodegen field
	const packageJsonPath = path.join(cwd, 'package.json');
	if (await fs.pathExists(packageJsonPath)) {
		try {
			const pkg = JSON.parse(await fs.readFile(packageJsonPath, 'utf-8'));
			if (pkg.apicodegen && typeof pkg.apicodegen === 'string') {
				return path.resolve(cwd, pkg.apicodegen);
			}
		} catch {
			// Ignore package.json parse errors
		}
	}

	return null;
}

/**
 * Merge multiple config sources with priority
 * Priority: defaults < env vars < config file < CLI args
 */
export function mergeConfigs(
	base: ApicodegenConfig,
	...sources: (Partial<ApicodegenConfig> | undefined)[]
): ApicodegenConfig {
	const result = { ...base };

	for (const source of sources) {
		if (!source) continue;

		for (const [key, value] of Object.entries(source)) {
			// Only override if value is defined and not null.
			// Explicit null is treated like undefined — callers usually want
			// "unset" semantics, not "set to null".
			if (value !== undefined && value !== null) {
				(result as Record<string, unknown>)[key] = value;
			}
		}
	}

	return result;
}

/**
 * Validate field types before the values reach the generator.
 */
export function validateConfigShape(config: Partial<ApicodegenConfig>): void {
	const fail = (key: string, expected: string): never => {
		throw new Error(`Invalid config field "${key}": expected ${expected}`);
	};

	if (config.spec !== undefined && typeof config.spec !== 'string') {
		fail('spec', 'a string');
	}
	if (config.output !== undefined && typeof config.output !== 'string') {
		fail('output', 'a string');
	}
	for (const key of ['verbose', 'watch', 'typeCheck', 'check'] as const) {
		if (config[key] !== undefined && typeof config[key] !== 'boolean') {
			fail(key, 'a boolean');
		}
	}
	if (
		config.adaptor !== undefined &&
		!Object.values(Adaptors).includes(config.adaptor as never)
	) {
		fail('adaptor', Object.values(Adaptors).join(' or '));
	}
	if (
		config.errorMode !== undefined &&
		config.errorMode !== 'throw' &&
		config.errorMode !== 'result'
	) {
		fail('errorMode', 'throw or result');
	}
	if (config.splitBy !== undefined && config.splitBy !== 'tag') {
		fail('splitBy', 'tag');
	}
	for (const key of [
		'includeTags',
		'excludeTags',
		'includePaths',
		'excludePaths',
	] as const) {
		const value = config[key];
		if (
			value !== undefined &&
			(!Array.isArray(value) || value.some((item) => typeof item !== 'string'))
		) {
			fail(key, 'an array of strings');
		}
	}
	if (
		config.requestOptions !== undefined &&
		(typeof config.requestOptions !== 'object' ||
			config.requestOptions === null ||
			Array.isArray(config.requestOptions))
	) {
		fail('requestOptions', 'an object');
	}
}

/**
 * Validate config has required fields
 */
export function validateConfig(
	config: Partial<ApicodegenConfig>
): config is ApicodegenConfig {
	if (!config.spec) {
		throw new Error(
			'Missing required field: spec (OpenAPI spec file path or URL)'
		);
	}
	return true;
}

/**
 * Load and resolve every config entry. A config file may define a single
 * object or a `specs` array for multi-spec projects.
 */
export async function loadConfigs(
	options: LoadConfigOptions = {}
): Promise<ResolvedConfig[]> {
	const cwd = options.cwd || process.cwd();
	const cliOptions = options.cliOptions || {};

	// 1. Load from environment variables
	const envConfig = loadFromEnv();

	// 2. Load from config file (if specified or found)
	let fileConfig: ConfigFileShape = {};
	let configFilePath: string | undefined;

	if (options.configFile) {
		configFilePath = path.resolve(cwd, options.configFile);
		fileConfig = await loadFromFile(configFilePath);
	} else {
		const foundPath = await findConfigFile(cwd);
		if (foundPath) {
			configFilePath = foundPath;
			fileConfig = await loadFromFile(foundPath);
		}
	}

	// 3. Check package.json inline config
	const packageJsonPath = path.join(cwd, 'package.json');
	let inlineConfig: Partial<ApicodegenConfig> = {};
	if (await fs.pathExists(packageJsonPath)) {
		try {
			const pkg = JSON.parse(await fs.readFile(packageJsonPath, 'utf-8'));
			if (pkg.apicodegen && typeof pkg.apicodegen === 'object') {
				inlineConfig = pkg.apicodegen as Partial<ApicodegenConfig>;
			}
		} catch {
			// Ignore
		}
	}

	const { specs, ...fileOptions } = fileConfig;
	const entries =
		Array.isArray(specs) && specs.length > 0
			? specs.map((entry) =>
					mergeConfigs({ spec: '', output: './output.ts' }, fileOptions, entry)
				)
			: [fileOptions];
	// `--spec` / `--output` cannot address more than one entry.
	const sharedCliOptions =
		entries.length === 1
			? cliOptions
			: Object.fromEntries(
					Object.entries(cliOptions).filter(
						([key]) => key !== 'spec' && key !== 'output'
					)
				);

	return entries.map((entry, index) => {
		const merged = mergeConfigs(
			{ spec: '', output: './output.ts' }, // defaults
			envConfig,
			inlineConfig,
			entry,
			sharedCliOptions
		);

		validateConfigShape(merged);
		validateConfig(merged);

		const name =
			options.name ||
			merged.name ||
			merged.baseURL ||
			merged.spec ||
			`api-${index + 1}`;

		return { ...merged, configFilePath, name };
	});
}

/**
 * Load a single config. Throws when the file defines no entries.
 */
export async function loadConfig(
	options: LoadConfigOptions = {}
): Promise<ResolvedConfig> {
	const configs = await loadConfigs(options);
	const config = configs[0];
	if (!config) {
		throw new Error('No API configs found');
	}
	return config;
}

/**
 * Create CLI options from config for commander
 */
export function configToCLIOptions(
	config: ApicodegenConfig
): Record<string, unknown> {
	const options: Record<string, unknown> = {};

	if (config.spec) options.spec = config.spec;
	if (config.output) options.output = config.output;
	if (config.adaptor) options.adaptor = config.adaptor;
	if (config.errorMode) options.errorMode = config.errorMode;
	if (config.splitBy) options.splitBy = config.splitBy;
	if (config.includeTags) options.includeTags = config.includeTags;
	if (config.excludeTags) options.excludeTags = config.excludeTags;
	if (config.includePaths) options.includePaths = config.includePaths;
	if (config.excludePaths) options.excludePaths = config.excludePaths;
	if (config.baseURL !== undefined) options.baseURL = config.baseURL;
	if (config.verbose) options.verbose = config.verbose;
	if (config.typeCheck) options.typeCheck = config.typeCheck;
	if (config.watch) options.watch = config.watch;
	if (config.check) options.check = config.check;
	if (config.importClientSource)
		options.importClientSource = config.importClientSource;

	return options;
}

/**
 * Convert resolved config to provider options format
 */
export function toProviderOptions(config: ResolvedConfig) {
	return {
		docURL: config.spec,
		output: config.output,
		adaptor: config.adaptor,
		baseURL: config.baseURL,
		importClientSource: config.importClientSource,
		verbose: config.verbose,
		requestOptions: config.requestOptions,
		errorMode: config.errorMode,
		splitBy: config.splitBy,
		includeTags: config.includeTags,
		excludeTags: config.excludeTags,
		includePaths: config.includePaths,
		excludePaths: config.excludePaths,
	};
}
