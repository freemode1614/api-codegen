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
	description?: string;
	schema?: JsonSchema;
}

/** One request or response payload. */
export interface ManifestMediaType {
	mediaType: string;
	type: string;
	schema?: JsonSchema;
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
	summary?: string;
	description?: string;
	parameters: ManifestParameter[];
	requestBody: ManifestMediaType[];
	responses: ManifestResponse[];
	security: SecurityRequirementObject[];
}

/** JSON Schema fragment for a named API type. */
export interface JsonSchema {
	$ref?: string;
	type?: string | string[];
	enum?: (string | number | null)[];
	const?: string | number | boolean;
	description?: string;
	format?: string;
	properties?: Record<string, JsonSchema>;
	required?: string[];
	items?: JsonSchema;
	additionalProperties?: boolean | JsonSchema;
	allOf?: JsonSchema[];
	anyOf?: JsonSchema[];
	oneOf?: JsonSchema[];
}

/** Stable metadata about a generated API, independent of the client code. */
export interface ApiManifest {
	manifestVersion: 1;
	generatorVersion: string;
	baseURL?: string;
	operations: ManifestOperation[];
	/** Named schemas as JSON Schema, keyed by the name used in operation types. */
	schemas: Record<string, JsonSchema>;
	/** Named enum members, keyed by the name used in operation types. */
	enums: Record<string, (string | number)[]>;
}

interface SchemaContext {
	/** Upper-camel emitted name → manifest schema key. */
	names: Map<string, string>;
	enums: Map<string, (string | number)[]>;
}

function schemaKey(name: string): string {
	return name.replaceAll('~', '~0').replaceAll('/', '~1');
}

function refName(ref: string): string {
	return ref.replace(/^#\/?/, '').split('/').pop() ?? ref;
}

function jsonType(type: string): string {
	return type === 'file' || type === 'blob' || type === 'binary'
		? 'string'
		: type;
}

function schemaToJson(
	schema: SchemaObject | undefined,
	context: SchemaContext
): JsonSchema {
	if (!schema) return {};

	if (schema.type === 'array') {
		const array = schema as ArrayTypeSchemaObject;
		const types = array.nullable ? ['array', 'null'] : 'array';
		return {
			type: types,
			items: schemaToJson(array.items, context),
		};
	}

	const value = schema as SingleTypeSchemaObject;
	const ref = value.ref ?? (value.isRef ? value.type : undefined);
	if (typeof ref === 'string') {
		const key = context.names.get(refName(ref)) ?? refName(ref);
		const target: JsonSchema = { $ref: `#/schemas/${schemaKey(key)}` };
		return value.nullable ? { anyOf: [target, { type: 'null' }] } : target;
	}

	const enumValues = context.enums.get(value.type);
	if (enumValues) {
		return value.nullable
			? { enum: [...enumValues, null] }
			: { enum: [...enumValues] };
	}

	if (
		typeof value.type === 'string' &&
		context.names.has(value.type) &&
		!value.properties
	) {
		const key = context.names.get(value.type) ?? value.type;
		const target: JsonSchema = { $ref: `#/schemas/${schemaKey(key)}` };
		return value.nullable ? { anyOf: [target, { type: 'null' }] } : target;
	}

	const rawTypes = value.types?.length
		? value.types
		: value.type
			? [value.type]
			: value.properties
				? ['object']
				: [];
	const types = [...new Set(rawTypes.map(jsonType))];
	if (value.nullable && !types.includes('null')) types.push('null');

	const result: JsonSchema = {};
	if (types.length === 1) result.type = types[0];
	else if (types.length > 1) result.type = types;
	if (value.const !== undefined) result.const = value.const;
	if (value.description) result.description = value.description;
	if (value.format) result.format = value.format;
	if (value.properties) {
		const properties = Object.entries(value.properties).map(
			([name, property]) => [name, schemaToJson(property, context)] as const
		);
		if (properties.length > 0)
			result.properties = Object.fromEntries(properties);
	}
	if (Array.isArray(value.required) && value.required.length > 0) {
		result.required = value.required;
	}
	if (value.additionalProperties !== undefined) {
		result.additionalProperties =
			typeof value.additionalProperties === 'boolean'
				? value.additionalProperties
				: schemaToJson(value.additionalProperties, context);
	}
	for (const key of ['allOf', 'anyOf', 'oneOf'] as const) {
		const members = value[key];
		if (members) {
			result[key] = members.map((member) => schemaToJson(member, context));
		}
	}

	return result;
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

function parameter(
	parameter: ParameterObject,
	context: SchemaContext
): ManifestParameter {
	return {
		name: parameter.name,
		in: parameter.in ?? 'body',
		required: parameter.required === true,
		type: schemaType(parameter.schema),
		...(parameter.description ? { description: parameter.description } : {}),
		...(parameter.schema
			? { schema: schemaToJson(parameter.schema, context) }
			: {}),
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
	const enums = Object.fromEntries(
		parsed.enums.map((entry) => [entry.name, [...entry.enum]])
	);
	const context: SchemaContext = {
		names: new Map(
			Object.keys(parsed.schemas).map((key) => [Base.upperCamelCase(key), key])
		),
		enums: new Map(Object.entries(enums)),
	};
	const schemas = Object.fromEntries(
		Object.entries(parsed.schemas).map(([key, schema]) => [
			key,
			schemaToJson(schema, context),
		])
	);

	for (const [path, entries] of Object.entries(parsed.apis)) {
		for (const operation of entries) {
			const responseTypes = operation.responseTypes
				? Object.entries(operation.responseTypes).flatMap(([status, media]) =>
						media.map((entry) => ({
							status,
							mediaType: entry.type,
							type: schemaType(entry.schema),
							...(entry.schema
								? { schema: schemaToJson(entry.schema, context) }
								: {}),
						}))
					)
				: (operation.responses ?? []).map((entry) => ({
						status: 'default',
						mediaType: entry.type,
						type: schemaType(entry.schema),
						...(entry.schema
							? { schema: schemaToJson(entry.schema, context) }
							: {}),
					}));

			operations.push({
				operationId:
					operation.operationId ?? Base.pathToFnName(path, operation.method),
				method: operation.method,
				path,
				tags: operation.tags ?? [],
				...(operation.summary ? { summary: operation.summary } : {}),
				...(operation.description
					? { description: operation.description }
					: {}),
				parameters: (operation.parameters ?? []).map((entry) =>
					parameter(entry, context)
				),
				requestBody: (operation.requestBody ?? [])
					.filter((entry) => entry.schema)
					.map((entry) => ({
						mediaType: entry.type,
						type: schemaType(entry.schema),
						schema: schemaToJson(entry.schema, context),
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
		schemas,
		enums,
	};
}
