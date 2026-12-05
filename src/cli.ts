#!/usr/bin/env node

import path from 'node:path';
import { createCommand } from 'commander';
import fs from 'fs-extra';
import * as packageJson from '../package.json' with { type: 'json' };
import {
	mergeRequestOptions,
	parseRequestOptions,
} from './cli/request-options.js';
import { loadConfigs, toProviderOptions } from './core/config.js';
import { findDrift } from './core/drift.js';
import { createErrors, isApicodegenError, wrapError } from './core/errors.js';
import { runTypeCheck } from './core/typecheck.js';
import { codeGen } from './openapi/index.js';

const version = packageJson.default.version;

import { logger } from './cli/logger.js';

interface CLIOptions {
	spec?: string;
	output?: string;
	adaptor?: 'fetch' | 'axios';
	errorMode?: 'throw' | 'result';
	splitBy?: 'tag';
	baseURL?: string;
	importClientSource?: string;
	watch?: boolean;
	typeCheck?: boolean;
	check?: boolean;
	includeTags?: string;
	excludeTags?: string;
	includePaths?: string;
	excludePaths?: string;
	header?: string[];
	timeout?: string;
	insecure?: boolean;
	verbose?: boolean;
	config?: string;
}

async function watchAndGenerate(
	options: Parameters<typeof codeGen>[0],
	typeCheck: boolean
): Promise<fs.FSWatcher> {
	const generate = async () => {
		try {
			const result = await codeGen(options);
			const { endpoints, schemas, duration } = result.stats;
			logger.success(
				`Regenerated ${options.output} (${endpoints} endpoints, ${schemas} schemas) ${duration}ms`
			);
			await checkOutput(options.output, typeCheck);
		} catch (error) {
			logger.error(error, true);
		}
	};

	const specPath = options.docURL;
	const dir = path.dirname(
		path.isAbsolute(specPath) ? specPath : path.resolve(process.cwd(), specPath)
	);

	// Watch mode must still produce the first build before waiting.
	await generate();

	const watcher: fs.FSWatcher = fs.watch(
		dir,
		{ persistent: true },
		async (event, filename) => {
			if (filename && (event === 'change' || event === 'rename')) {
				logger.fileChange(filename);
				await generate();
			}
		}
	);

	return watcher;
}

async function checkOutput(
	output: string | undefined,
	enabled: boolean | undefined
): Promise<void> {
	if (!enabled || !output) return;
	const errors = await runTypeCheck(output);
	if (errors.length > 0) {
		logger.warn(`Type check failed for ${output}`);
		for (const error of errors) logger.warn(`  ${error}`);
	}
}

function resolveDocURL(docURL: string, baseURL?: string): string {
	if (docURL.startsWith('http://') || docURL.startsWith('https://')) {
		return docURL;
	}

	// Absolute local paths (POSIX or Windows) pass through unchanged — the
	// generator will pick the file transport via `Base.resolveSpecURL`.
	if (docURL.startsWith('/') || /^[A-Za-z]:[\\/]/.test(docURL)) {
		return docURL;
	}

	// Relative path → resolve against cwd so the generator can read it as a
	// local file rather than calling undici.
	if (baseURL) {
		return new URL(docURL, baseURL).href;
	}
	return path.resolve(process.cwd(), docURL);
}

async function validateSpecPath(specPath: string): Promise<void> {
	if (specPath.startsWith('http://') || specPath.startsWith('https://')) {
		return;
	}

	const filePath = specPath.replace(/^file:\/\//, '');
	const absolutePath = path.isAbsolute(filePath)
		? filePath
		: path.resolve(process.cwd(), filePath);

	const exists = await fs.pathExists(absolutePath);
	if (!exists) {
		throw createErrors.specNotFound(absolutePath);
	}
}

function isRemoteURL(url: string): boolean {
	return url.startsWith('http://') || url.startsWith('https://');
}

/** Split a comma-separated CLI value; empty values mean "no filter". */
function toList(value?: string): string[] | undefined {
	const items = value
		?.split(',')
		.map((item) => item.trim())
		.filter(Boolean);
	return items?.length ? items : undefined;
}

const cli = createCommand('apicodegen');

cli
	.name('apicodegen')
	.version(version)
	.description('API code generation from OpenAPI specifications')
	.argument('[spec]', 'URL or path to OpenAPI documentation')
	.option('-s, --spec <path>', 'OpenAPI spec file path or URL')
	.option('-o, --output <path>', 'Output file path')
	.option(
		'-a, --adaptor <type>',
		'HTTP client adaptor (fetch|axios, default: fetch)'
	)
	.option('-b, --baseURL <url>', 'Base URL for API endpoints')
	.option(
		'--error-mode <mode>',
		'Non-2xx handling in generated clients (throw|result, default: as-is)'
	)
	.option(
		'--split-by <mode>',
		'Split output into one file per tag (tag; default: single file)'
	)
	.option('--include-tags <tags>', 'Only generate operations with these tags')
	.option('--exclude-tags <tags>', 'Skip operations with these tags')
	.option('--include-paths <paths>', 'Only generate paths with these prefixes')
	.option('--exclude-paths <paths>', 'Skip paths with these prefixes')
	.option(
		'--header <header>',
		'Header when fetching the spec, "Key: Value" (repeatable)',
		(value: string, previous: string[] = []) => [...previous, value],
		[]
	)
	.option('--timeout <ms>', 'Timeout when fetching the spec, in milliseconds')
	.option('--insecure', 'Skip TLS verification when fetching the spec')
	.option('-c, --config <path>', 'Path to config file')
	.option('-w, --watch', 'Watch for file changes and regenerate')
	.option(
		'--check',
		'Exit non-zero if output differs from the spec, without writing'
	)
	.option('--typecheck', 'Type-check generated output')
	.option('-v, --verbose', 'Enable verbose logging')
	.option(
		'--importClientSource <source>',
		'Import line prepended to the output (required for the axios adaptor)'
	)
	.action(async (specArg: string | undefined, options: CLIOptions) => {
		logger.banner(version);

		if (!specArg && !options.spec && !options.config) {
			logger.info('Usage: apicodegen [options] [spec]');
			logger.info("Run 'apicodegen --help' for full options.");
			return;
		}

		const cliOptions: Record<string, unknown> = {};
		if (options.spec) cliOptions.spec = options.spec;
		if (options.output) cliOptions.output = options.output;
		if (options.adaptor) cliOptions.adaptor = options.adaptor;
		if (options.errorMode) cliOptions.errorMode = options.errorMode;
		if (options.splitBy) cliOptions.splitBy = options.splitBy;
		const includeTags = toList(options.includeTags);
		if (includeTags) cliOptions.includeTags = includeTags;
		const excludeTags = toList(options.excludeTags);
		if (excludeTags) cliOptions.excludeTags = excludeTags;
		const includePaths = toList(options.includePaths);
		if (includePaths) cliOptions.includePaths = includePaths;
		const excludePaths = toList(options.excludePaths);
		if (excludePaths) cliOptions.excludePaths = excludePaths;
		if (options.baseURL) cliOptions.baseURL = options.baseURL;
		if (options.verbose) cliOptions.verbose = options.verbose;
		if (options.watch) cliOptions.watch = options.watch;
		if (options.typeCheck) cliOptions.typeCheck = options.typeCheck;
		if (options.check) cliOptions.check = options.check;
		if (options.importClientSource)
			cliOptions.importClientSource = options.importClientSource;

		if (specArg) {
			cliOptions.spec = specArg;
		}

		try {
			const cliRequestOptions = parseRequestOptions({
				header: options.header,
				timeout: options.timeout,
				insecure: options.insecure,
			});

			const configs = await loadConfigs({
				cwd: process.cwd(),
				configFile: options.config,
				cliOptions,
			});

			const watchers: fs.FSWatcher[] = [];

			for (const config of configs) {
				await validateSpecPath(config.spec);
				config.requestOptions = mergeRequestOptions(
					config.requestOptions,
					cliRequestOptions
				);

				const resolvedDocURL = resolveDocURL(config.spec, config.baseURL);

				const codeGenOptions = {
					...toProviderOptions(config),
					docURL: resolvedDocURL,
				};

				if (config.watch) {
					logger.watching(`Watching ${config.name} for changes...`);
					watchers.push(
						await watchAndGenerate(codeGenOptions, !!config.typeCheck)
					);
				} else if (config.check) {
					const result = await codeGen({ ...codeGenOptions, output: '' });
					const issues = await findDrift(result, config.output);
					if (issues.length === 0) {
						logger.success(`Output is up to date: ${config.output}`);
					} else {
						logger.warn(`Output is out of date: ${config.output}`);
						for (const issue of issues) {
							logger.warn(`  ${issue.reason}: ${issue.file}`);
						}
						process.exitCode = 1;
					}
				} else {
					if (isRemoteURL(resolvedDocURL)) {
						logger.loading(`Fetching spec from ${resolvedDocURL}...`);
					}
					const result = await codeGen(codeGenOptions);
					const { endpoints, schemas, duration } = result.stats;
					logger.success(
						`Generated ${config.output} (${endpoints} endpoints, ${schemas} schemas) ${duration}ms`
					);
					await checkOutput(config.output, config.typeCheck);
				}
			}

			if (watchers.length > 0) {
				const shutdown = async () => {
					logger.shutdown();
					await Promise.all(watchers.map((watcher) => watcher.close()));
					process.exit(0);
				};

				process.on('SIGINT', shutdown);
				process.on('SIGTERM', shutdown);
			}
		} catch (error) {
			if (isApicodegenError(error)) {
				logger.error(error, options.verbose);
			} else {
				const wrapped = wrapError(error, {
					code: 'E_GENERATION_FAILED',
					message: 'An unexpected error occurred',
				});
				logger.error(wrapped, options.verbose);
			}
			process.exit(1);
		}
	});

cli.parse();
