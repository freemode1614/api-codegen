import type {
	ApiManifest,
	JsonSchema,
	ManifestOperation,
	ManifestParameter,
} from './manifest.js';

/** One tool, with a JSON Schema describing its arguments. */
export interface ToolDefinition {
	name: string;
	description: string;
	inputSchema: JsonSchema;
}

/** Tool file consumed by agents or adapted to a provider-specific format. */
export interface ToolFile {
	toolVersion: 1;
	generatorVersion: string;
	tools: ToolDefinition[];
}

function refKey(ref: string): string | undefined {
	const prefix = '#/schemas/';
	if (!ref.startsWith(prefix)) return undefined;
	return ref.slice(prefix.length).replaceAll('~1', '/').replaceAll('~0', '~');
}

/** Inline `#/schemas/...` references; recursive cycles become permissive. */
function resolveSchema(
	schema: JsonSchema,
	manifest: ApiManifest,
	seen: Set<string> = new Set()
): JsonSchema {
	if (schema.$ref) {
		const key = refKey(schema.$ref);
		if (!key || seen.has(key)) return {};
		const target = manifest.schemas[key];
		if (!target) return {};
		return resolveSchema(target, manifest, new Set(seen).add(key));
	}

	const next: JsonSchema = { ...schema };
	if (schema.properties) {
		next.properties = Object.fromEntries(
			Object.entries(schema.properties).map(([name, property]) => [
				name,
				resolveSchema(property, manifest, seen),
			])
		);
	}
	if (schema.items) next.items = resolveSchema(schema.items, manifest, seen);
	if (
		schema.additionalProperties &&
		typeof schema.additionalProperties === 'object'
	) {
		next.additionalProperties = resolveSchema(
			schema.additionalProperties,
			manifest,
			seen
		);
	}
	for (const key of ['allOf', 'anyOf', 'oneOf'] as const) {
		const members = schema[key];
		if (members) {
			next[key] = members.map((member) =>
				resolveSchema(member, manifest, seen)
			);
		}
	}

	return next;
}

function parameterSchema(parameter: ManifestParameter): JsonSchema {
	if (parameter.schema) return parameter.schema;
	switch (parameter.type) {
		case 'integer':
		case 'number':
		case 'boolean':
		case 'string':
		case 'array':
		case 'object':
			return { type: parameter.type };
		default:
			return { type: 'string' };
	}
}

function toolName(operationId: string): string {
	return operationId.replace(/[^A-Za-z0-9_-]/g, '_') || 'operation';
}

function uniqueName(base: string, used: Set<string>): string {
	let name = base;
	let index = 2;
	while (used.has(name)) {
		name = `${base}_${index}`;
		index += 1;
	}
	used.add(name);
	return name;
}

function toTool(
	operation: ManifestOperation,
	manifest: ApiManifest,
	usedNames: Set<string>
): ToolDefinition {
	const properties: Record<string, JsonSchema> = {};
	const required: string[] = [];
	const propertyNames = new Set<string>();

	for (const parameter of operation.parameters) {
		const name = uniqueName(parameter.name, propertyNames);
		const schema = resolveSchema(parameterSchema(parameter), manifest);
		properties[name] = parameter.description
			? { ...schema, description: parameter.description }
			: schema;
		if (parameter.required || parameter.in === 'path') required.push(name);
	}

	const requestBody =
		operation.requestBody.find(
			(entry) => entry.mediaType === 'application/json'
		) ?? operation.requestBody[0];
	if (requestBody?.schema) {
		const base = propertyNames.has('body') ? 'requestBody' : 'body';
		const name = uniqueName(base, propertyNames);
		properties[name] = resolveSchema(requestBody.schema, manifest);
	}

	const intro = operation.summary?.trim() || operation.description?.trim();
	const description = [
		intro,
		`${operation.method.toUpperCase()} ${operation.path}`,
	]
		.filter(Boolean)
		.join(' — ');

	return {
		name: uniqueName(toolName(operation.operationId), usedNames),
		description,
		inputSchema: {
			type: 'object',
			properties,
			...(required.length > 0 ? { required } : {}),
			additionalProperties: false,
		},
	};
}

/**
 * Build one JSON Schema tool per operation.
 *
 * @param manifest - Parsed API metadata, including named schemas.
 */
export function buildTools(manifest: ApiManifest): ToolFile {
	const usedNames = new Set<string>();
	return {
		toolVersion: 1,
		generatorVersion: manifest.generatorVersion,
		tools: manifest.operations.map((operation) =>
			toTool(operation, manifest, usedNames)
		),
	};
}
