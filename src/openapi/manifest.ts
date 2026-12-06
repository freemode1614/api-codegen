import packageJson from '../../package.json' with { type: 'json' };
import { Base } from '../core/base/Base.js';
import type {
	ArrayTypeSchemaObject,
	ParameterObject,
	ProviderInitOptions,
	ProviderInitResult,
	SchemaObject,
	SecurityRequirementObject,
	SingleTypeSchemaObject,
} from '../core/interface.js';

/** One operation parameter, normalized for machine consumption. */
export interface ManifestParameter {
	name: string;
	in: string;
	required: boolean;
	type: string;
}

/** One request or response payload. */
export interface ManifestMediaType {
	mediaType: string;
	type: string;
}

/** One declared response status and its payloads. */
export interface ManifestResponse extends ManifestMediaType {
	status: string;
}

/** One API operation exposed by the generated client. */
export interface ManifestOperation {
	operationId: string;
	method: string;
	path: string;
	tags: string[];
	parameters: ManifestParameter[];
	requestBody: ManifestMediaType[];
	responses: ManifestResponse[];
	security: SecurityRequirementObject[];
}

/** Stable metadata about a generated API, independent of the client code. */
export interface ApiManifest {
	manifestVersion: 1;
	generatorVersion: string;
	baseURL?: string;
	operations: ManifestOperation[];
}

function schemaType(schema: SchemaObject | undefined): string {
	if (!schema) return 'unknown';

	if (schema.type === 'array') {
		const items = (schema as ArrayTypeSchemaObject).items;
		return `array<${schemaType(items)}>`;
	}

	const value = schema as SingleTypeSchemaObject;
	if (value.types?.length) return value.types.join(' | ');
	return typeof value.type === 'string' ? value.type : 'unknown';
}

function parameter(parameter: ParameterObject): ManifestParameter {
	return {
		name: parameter.name,
		in: parameter.in ?? 'body',
		required: parameter.required === true,
		type: schemaType(parameter.schema),
	};
}

/**
 * Build the `api-manifest.json` payload from the parsed, filtered operations.
 *
 * @param parsed - Provider output, including read/write variants and filters.
 * @param options - Resolved generation options (baseURL is already inferred).
 */
export function buildManifest(
	parsed: ProviderInitResult,
	options: ProviderInitOptions
): ApiManifest {
	const operations: ManifestOperation[] = [];

	for (const [path, entries] of Object.entries(parsed.apis)) {
		for (const operation of entries) {
			const responseTypes = operation.responseTypes
				? Object.entries(operation.responseTypes).flatMap(([status, media]) =>
						media.map((entry) => ({
							status,
							mediaType: entry.type,
							type: schemaType(entry.schema),
						}))
					)
				: (operation.responses ?? []).map((entry) => ({
						status: 'default',
						mediaType: entry.type,
						type: schemaType(entry.schema),
					}));

			operations.push({
				operationId:
					operation.operationId ?? Base.pathToFnName(path, operation.method),
				method: operation.method,
				path,
				tags: operation.tags ?? [],
				parameters: (operation.parameters ?? []).map(parameter),
				requestBody: (operation.requestBody ?? [])
					.filter((entry) => entry.schema)
					.map((entry) => ({
						mediaType: entry.type,
						type: schemaType(entry.schema),
					})),
				responses: responseTypes,
				security: operation.security ?? [],
			});
		}
	}

	return {
		manifestVersion: 1,
		generatorVersion: packageJson.version,
		baseURL: options.baseURL,
		operations,
	};
}
