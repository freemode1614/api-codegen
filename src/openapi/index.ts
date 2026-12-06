import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createScopedLogger } from '@moccona/logger';
import type { OpenAPI, OpenAPIV2, OpenAPIV3, OpenAPIV3_1 } from 'openapi-types';
import type {
	Adaptors,
	ProviderInitOptions,
	ProviderInitResult,
} from '../core/index.js';
import {
	type Adapter,
	AxiosAdapter,
	Adaptors as ads,
	Base,
	createErrors,
	FetchAdapter,
	Generator,
	Provider,
} from '../core/index.js';
import { filterApis } from './filter.js';
import { type ApiManifest, buildManifest } from './manifest.js';
import { splitReadWrite } from './read-write.js';
import { V2 } from './V2.js';
import { V3 } from './V3.js';
import { V3_1 } from './V3_1.js';

const logger = createScopedLogger('OpenAPI');

export enum OpenAPIVersion {
	v2 = 'v2',
	v3 = 'v3',
	v3_1 = 'v3_1',
	unknown = 'unknown',
}

function getDocVersion(doc: OpenAPI.Document) {
	const raw =
		(doc as OpenAPIV3.Document).openapi || (doc as OpenAPIV2.Document).swagger;

	if (typeof raw !== 'string' || raw.length === 0) {
		return OpenAPIVersion.unknown;
	}

	const version = raw.slice(0, 3);

	switch (version) {
		case '3.1':
			return OpenAPIVersion.v3_1;
		case '3.0':
			return OpenAPIVersion.v3;
		case '2.0':
			return OpenAPIVersion.v2;
		default:
			return OpenAPIVersion.unknown;
	}
}

export class OpenAPIProvider extends Provider {
	public parse(doc: OpenAPIV3.Document): ProviderInitResult {
		const version = getDocVersion(doc);

		logger.debug(`openapi version ${version}`);

		switch (version) {
			case OpenAPIVersion.v2:
				return new V2(doc as unknown as OpenAPIV2.Document).init();
			case OpenAPIVersion.v3:
				return new V3(doc as unknown as OpenAPIV3.Document).init();
			case OpenAPIVersion.v3_1:
				return new V3_1(doc as unknown as OpenAPIV3_1.Document).init();
			default:
				throw new Error(`Not a valid OpenAPI version: ${version}`);
		}
	}
}

function getAdaptor(type: keyof typeof Adaptors): Adapter {
	switch (type) {
		case ads.axios:
			return new AxiosAdapter();
		default:
			return new FetchAdapter();
	}
}

/**
 * Use the document's first server when the caller did not configure a base URL.
 * Server variables fall back to their declared defaults.
 */
function inferBaseURL(doc: OpenAPI.Document): string | undefined {
	const v3 = doc as OpenAPIV3.Document;
	const server = v3.servers?.[0];
	if (server?.url) {
		const url = server.url.replace(/\{([^}]+)\}/g, (_, name: string) => {
			return server.variables?.[name]?.default ?? `{${name}}`;
		});
		return url.replace(/\/+$/, '');
	}

	const v2 = doc as OpenAPIV2.Document;
	if (v2.host) {
		const scheme = v2.schemes?.[0] ?? 'https';
		return `${scheme}://${v2.host}${(v2.basePath ?? '').replace(/\/+$/, '')}`;
	}

	return undefined;
}

export interface CodeGenResult {
	code: string;
	/** Additional files when `splitBy` is enabled (name → content). */
	files?: Record<string, string>;
	/** Operation metadata for `--manifest` output. */
	manifest?: ApiManifest;
	stats: {
		endpoints: number;
		schemas: number;
		duration: number;
	};
}

export async function codeGen(
	initOptions: ProviderInitOptions
): Promise<CodeGenResult> {
	const startTime = Date.now();
	const { verbose } = initOptions;

	if (initOptions.silent) {
		logger.setLevel('error');
	} else if (verbose) {
		logger.setLevel('debug');
	} else {
		logger.setLevel('info');
	}

	if (!initOptions.silent) {
		logger.info(`Fetch document from ${initOptions.docURL}`);
	}

	const { transport, source } = Base.resolveSpecURL(initOptions.docURL);
	const rawDoc =
		transport === 'file'
			? await (async () => {
					let raw: string;
					try {
						raw = await readFile(source, 'utf8');
					} catch (error) {
						if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
							throw createErrors.specNotFound(source, error as Error);
						}
						throw new Error(
							`Failed to read OpenAPI spec from ${source}: ${
								error instanceof Error ? error.message : String(error)
							}`
						);
					}
					return Base.parseDoc(raw, source) as unknown;
				})()
			: await Base.fetchDoc(source, initOptions.requestOptions);

	const doc = await Base.bundleExternalRefs(
		rawDoc,
		source,
		initOptions.requestOptions
	);

	const options: ProviderInitOptions = {
		...initOptions,
		baseURL:
			initOptions.baseURL ?? inferBaseURL(doc as unknown as OpenAPI.Document),
	};

	const provider = new OpenAPIProvider(options, doc);
	const {
		enums,
		schemas,
		parameters,
		responses,
		requestBodies,
		securitySchemes,
		apis,
	} = provider;

	const adaptor = getAdaptor(initOptions.adaptor ?? ads.fetch);
	const split = splitReadWrite({
		enums,
		schemas,
		parameters,
		responses,
		requestBodies,
		securitySchemes,
		apis,
	});
	const parsed: ProviderInitResult = {
		...split,
		apis: filterApis(split.apis, options),
	};

	const multi =
		initOptions.splitBy === 'tag'
			? await Generator.genCodeMulti(parsed, options, adaptor)
			: undefined;
	const code =
		multi?.code ?? (await Generator.genCode(parsed, options, adaptor));

	if (initOptions.output) {
		if (multi) {
			for (const [name, content] of Object.entries(multi.files)) {
				await Generator.write(content, join(initOptions.output, name));
			}
		} else {
			await Generator.write(code, initOptions.output);
		}
	}

	const duration = Date.now() - startTime;
	const endpoints = Object.keys(apis).length;
	const schemasCount = Object.keys(schemas).length;

	return {
		code,
		...(multi ? { files: multi.files } : {}),
		manifest: buildManifest(parsed, options),
		stats: {
			endpoints,
			schemas: schemasCount,
			duration,
		},
	};
}

export type { ProviderInitOptions } from '../core/index.js';
export type {
	ApiManifest,
	JsonSchema,
	ManifestMediaType,
	ManifestOperation,
	ManifestParameter,
	ManifestResponse,
} from './manifest.js';
