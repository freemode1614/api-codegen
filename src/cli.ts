#!/usr/bin/env node

import path from 'node:path';
import { createCommand } from 'commander';
import fs from 'fs-extra';
import * as packageJson from '../package.json' with { type: 'json' };
import { type CliFlags, toCliOverrides } from './cli/options.js';
import {
	mergeRequestOptions,
	parseRequestOptions,
} from './cli/request-options.js';
import { loadConfigs, toProviderOptions } from './core/config.js';
import { type DriftIssue, findDrift } from './core/drift.js';
import {
	ApicodegenError,
	createErrors,
	ErrorCodes,
	isApicodegenError,
	wrapError,
} from './core/errors.js';
import { runTypeCheck } from './core/typecheck.js';
import { buildAgentDocs } from './openapi/agent-docs.js';
import { codeGen } from './openapi/index.js';
import type { ApiManifest } from './openapi/manifest.js';
import { buildTools } from './openapi/tools.js';

const version = packageJson.default.version;

import { logger } from './cli/logger.js';

interface JsonResult {
	name: string;
	output: string;
	status: 'generated' | 'up-to-date' | 'drift';
	endpoints?: number;
	schemas?: number;
	duration?: number;
	issues?: DriftIssue[];
	typeCheckErrors?: string[];
}

interface JsonReport {
	schemaVersion: 1;
	command: 'generate' | 'check';
	status: 'ok' | 'drift' | 'error';
	results: JsonResult[];
	error?: unknown;
}

function writeJson(report: JsonReport): void {
	process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

function manifestJson(manifest: ApiManifest): string {
	return `${JSON.stringify(manifest, null, 2)}\n`;
}

function toolsJson(manifest: ApiManifest): string {
	return `${JSON.stringify(buildTools(manifest), null, 2)}\n`;
}

async function writeManifest(
	manifestPath: string | undefined,
	manifest: ApiManifest | undefined
): Promise<void> {
	if (!manifestPath || !manifest) return;
	await fs.outputFile(manifestPath, manifestJson(manifest));
}

async function findManifestDrift(
	manifestPath: string,
	manifest: ApiManifest | undefined
): Promise<DriftIssue[]> {
	if (!manifest) return [];
	return findFileDrift(manifestPath, manifestJson(manifest));
}

async function findFileDrift(
	filePath: string,
	expected: string
): Promise<DriftIssue[]> {
	try {
		const actual = await fs.readFile(filePath, 'utf8');
		return actual === expected ? [] : [{ file: filePath, reason: 'differs' }];
	} catch {
		return [{ file: filePath, reason: 'missing' }];
	}
}

async function watchAndGenerate(
	options: Parameters<typeof codeGen>[0],
	typeCheck: boolean,
	afterGenerate?: (manifest: ApiManifest | undefined) => Promise<void>
): Promise<fs.FSWatcher> {
	const generate = async () => {
		try {
			const result = await codeGen(options);
			await afterGenerate?.(result.manifest);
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
	.option('--json', 'Output a stable JSON report instead of human logs')
	.option(
		'--manifest <file>',
		'Write an api-manifest.json with operation metadata'
	)
	.option(
		'--agent-docs <file>',
		'Write a Markdown reference for agents using the client'
	)
	.option(
		'--tools <file>',
		'Write JSON Schema tool definitions for the API operations'
	)
	.option('-v, --verbose', 'Enable verbose logging')
	.option(
		'--importClientSource <source>',
		'Import line prepended to the output (required for the axios adaptor)'
	)
	.action(async (specArg: string | undefined, options: CliFlags) => {
		const json = options.json === true;
		if (!json) logger.banner(version);

		if (!specArg && !options.spec && !options.config) {
			if (json) {
				writeJson({
					schemaVersion: 1,
					command: 'generate',
					status: 'error',
					results: [],
					error: {
						code: ErrorCodes.CONFIG_INVALID,
						message: 'No spec or config file provided',
					},
				});
				process.exitCode = 1;
				return;
			}
			logger.info('Usage: apicodegen [options] [spec]');
			logger.info("Run 'apicodegen --help' for full options.");
			return;
		}

		const cliOptions = toCliOverrides(options);
		const manifestPath = options.manifest
			? path.resolve(process.cwd(), options.manifest)
			: undefined;
		const agentDocsPath = options.agentDocs
			? path.resolve(process.cwd(), options.agentDocs)
			: undefined;
		const toolsPath = options.tools
			? path.resolve(process.cwd(), options.tools)
			: undefined;
		const jsonResults: JsonResult[] = [];
		let jsonCommand: 'generate' | 'check' = options.check
			? 'check'
			: 'generate';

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

			if (json && configs.some((config) => config.watch)) {
				throw new ApicodegenError({
					code: ErrorCodes.CONFIG_INVALID,
					message: '--json cannot be combined with --watch',
					suggestions: ['Run the watch command without --json'],
				});
			}
			if (manifestPath && configs.length > 1) {
				throw new ApicodegenError({
					code: ErrorCodes.CONFIG_INVALID,
					message: '--manifest requires a single API config',
					suggestions: ['Run the command once per spec instead'],
				});
			}
			if (agentDocsPath && configs.length > 1) {
				throw new ApicodegenError({
					code: ErrorCodes.CONFIG_INVALID,
					message: '--agent-docs requires a single API config',
					suggestions: ['Run the command once per spec instead'],
				});
			}
			if (toolsPath && configs.length > 1) {
				throw new ApicodegenError({
					code: ErrorCodes.CONFIG_INVALID,
					message: '--tools requires a single API config',
					suggestions: ['Run the command once per spec instead'],
				});
			}
			jsonCommand = configs.every((config) => config.check)
				? 'check'
				: 'generate';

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
					...(json ? { silent: true } : {}),
				};
				const docsOptions = {
					output: config.output,
					adaptor: config.adaptor,
					errorMode: config.errorMode,
					splitBy: config.splitBy,
				};
				const writeExtras = async (manifest: ApiManifest | undefined) => {
					await writeManifest(manifestPath, manifest);
					if (agentDocsPath && manifest) {
						await fs.outputFile(
							agentDocsPath,
							buildAgentDocs(manifest, docsOptions)
						);
					}
					if (toolsPath && manifest) {
						await fs.outputFile(toolsPath, toolsJson(manifest));
					}
				};

				if (config.watch) {
					logger.watching(`Watching ${config.name} for changes...`);
					watchers.push(
						await watchAndGenerate(
							codeGenOptions,
							!!config.typeCheck,
							writeExtras
						)
					);
				} else if (config.check) {
					const result = await codeGen({ ...codeGenOptions, output: '' });
					const issues = [
						...(await findDrift(result, config.output)),
						...(manifestPath
							? await findManifestDrift(manifestPath, result.manifest)
							: []),
						...(agentDocsPath && result.manifest
							? await findFileDrift(
									agentDocsPath,
									buildAgentDocs(result.manifest, docsOptions)
								)
							: []),
						...(toolsPath && result.manifest
							? await findFileDrift(toolsPath, toolsJson(result.manifest))
							: []),
					];
					if (json) {
						jsonResults.push({
							name: config.name,
							output: config.output,
							status: issues.length > 0 ? 'drift' : 'up-to-date',
							...(issues.length > 0 ? { issues } : {}),
						});
					} else if (issues.length === 0) {
						logger.success(`Output is up to date: ${config.output}`);
					} else {
						logger.warn(`Output is out of date: ${config.output}`);
						for (const issue of issues) {
							logger.warn(`  ${issue.reason}: ${issue.file}`);
						}
					}
					if (issues.length > 0) process.exitCode = 1;
				} else {
					if (!json && isRemoteURL(resolvedDocURL)) {
						logger.loading(`Fetching spec from ${resolvedDocURL}...`);
					}
					const result = await codeGen(codeGenOptions);
					await writeExtras(result.manifest);
					const { endpoints, schemas, duration } = result.stats;
					if (json) {
						const typeCheckErrors = config.typeCheck
							? await runTypeCheck(config.output)
							: [];
						jsonResults.push({
							name: config.name,
							output: config.output,
							status: 'generated',
							endpoints,
							schemas,
							duration,
							...(typeCheckErrors.length > 0 ? { typeCheckErrors } : {}),
						});
					} else {
						logger.success(
							`Generated ${config.output} (${endpoints} endpoints, ${schemas} schemas) ${duration}ms`
						);
						await checkOutput(config.output, config.typeCheck);
					}
				}
			}

			if (json) {
				writeJson({
					schemaVersion: 1,
					command: jsonCommand,
					status: jsonResults.some((result) => result.status === 'drift')
						? 'drift'
						: 'ok',
					results: jsonResults,
				});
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
			const normalized = isApicodegenError(error)
				? error
				: wrapError(error, {
						code: 'E_GENERATION_FAILED',
						message: 'An unexpected error occurred',
					});
			if (json) {
				writeJson({
					schemaVersion: 1,
					command: jsonCommand,
					status: 'error',
					results: jsonResults,
					error: normalized.toJSON(),
				});
			} else {
				logger.error(normalized, options.verbose);
			}
			process.exit(1);
		}
	});

cli.parse();
