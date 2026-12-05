import { Base } from '../core/base/Base.js';
import type {
	ArrayTypeSchemaObject,
	MediaTypeObject,
	OperationObject,
	PathsObject,
	ProviderInitResult,
	SchemaObject,
	SingleTypeSchemaObject,
} from '../core/interface.js';

type Flag = 'readOnly' | 'writeOnly';
type Suffix = 'Input' | 'Output';

interface Variant {
	/** Emitted original type name → emitted variant type name. */
	names: Map<string, string>;
	/** Schema key → generated variant key. */
	keys: Map<string, string>;
}

function single(schema: SchemaObject): SingleTypeSchemaObject {
	return schema as SingleTypeSchemaObject;
}

/** True when a schema carries the flag anywhere except through a `$ref`. */
function containsFlag(schema: SchemaObject | undefined, flag: Flag): boolean {
	if (!schema) return false;
	const value = single(schema);
	if (value[flag]) return true;
	if (value.properties) {
		for (const prop of Object.values(value.properties)) {
			if (containsFlag(prop, flag)) return true;
		}
	}
	if (schema.type === 'array') {
		return containsFlag((schema as ArrayTypeSchemaObject).items, flag);
	}
	for (const key of ['allOf', 'anyOf', 'oneOf'] as const) {
		const members = value[key];
		if (members?.some((member) => containsFlag(member, flag))) return true;
	}
	const additional = value.additionalProperties;
	return (
		!!additional &&
		typeof additional === 'object' &&
		containsFlag(additional as SchemaObject, flag)
	);
}

/** The referenced emitted type name, when a schema is only a reference. */
function refType(schema: SchemaObject): string | undefined {
	const value = single(schema);
	if (value.ref) return Base.upperCamelCase(Base.ref2name(value.ref));
	if (value.properties || value.oneOf || value.anyOf || value.allOf) {
		return undefined;
	}
	if (schema.type === 'array') return undefined;
	return typeof value.type === 'string'
		? Base.upperCamelCase(value.type)
		: undefined;
}

function dependsOn(schema: SchemaObject, names: Set<string>): boolean {
	const ref = refType(schema);
	if (ref && names.has(ref)) return true;
	const value = single(schema);
	if (value.properties) {
		for (const prop of Object.values(value.properties)) {
			if (dependsOn(prop, names)) return true;
		}
	}
	if (schema.type === 'array') {
		const items = (schema as ArrayTypeSchemaObject).items;
		return !!items && dependsOn(items, names);
	}
	for (const key of ['allOf', 'anyOf', 'oneOf'] as const) {
		if (value[key]?.some((member) => dependsOn(member, names))) return true;
	}
	const additional = value.additionalProperties;
	return (
		!!additional &&
		typeof additional === 'object' &&
		dependsOn(additional as SchemaObject, names)
	);
}

/**
 * Pick the schemas that need an Input/Output variant.
 *
 * A schema qualifies when it contains the flag directly, or references a
 * schema that does. The fixed point makes nested references follow.
 */
function buildVariant(
	schemas: Record<string, SchemaObject>,
	flag: Flag,
	suffix: Suffix
): Variant {
	const seeded = new Set<string>();
	const emitted = new Map<string, string>();
	for (const key of Object.keys(schemas)) {
		emitted.set(Base.upperCamelCase(key), key);
		if (containsFlag(schemas[key], flag)) seeded.add(key);
	}

	let changed = true;
	while (changed) {
		changed = false;
		const seededNames = new Set(
			[...seeded].map((key) => Base.upperCamelCase(key))
		);
		for (const key of Object.keys(schemas)) {
			if (!seeded.has(key) && dependsOn(schemas[key], seededNames)) {
				seeded.add(key);
				changed = true;
			}
		}
	}

	const names = new Map<string, string>();
	const keys = new Map<string, string>();
	const taken = new Set(emitted.keys());
	for (const key of seeded) {
		const variantKey = key + suffix;
		const variantName = Base.upperCamelCase(variantKey);
		if (taken.has(variantName)) continue;
		taken.add(variantName);
		names.set(Base.upperCamelCase(key), variantName);
		keys.set(key, variantKey);
	}

	return { names, keys };
}

/** Clone a schema with flagged properties removed and variant refs remapped. */
function transform(
	schema: SchemaObject,
	flag: Flag,
	names: Map<string, string>
): SchemaObject {
	const ref = refType(schema);
	if (ref && names.has(ref)) {
		const { ref: _ref, ...rest } = single(schema);
		return { ...rest, type: names.get(ref)! } as SchemaObject;
	}

	if (schema.type === 'array') {
		const array = schema as ArrayTypeSchemaObject;
		return {
			...array,
			items: array.items ? transform(array.items, flag, names) : undefined,
		};
	}

	const value = single(schema);
	const next: SingleTypeSchemaObject = { ...value };

	if (value.properties) {
		const properties: Record<string, SchemaObject> = {};
		for (const [key, prop] of Object.entries(value.properties)) {
			if (single(prop)[flag]) continue;
			properties[key] = transform(prop, flag, names);
		}
		next.properties = properties;
		if (Array.isArray(value.required)) {
			next.required = value.required.filter((key) => key in properties);
		}
	}

	for (const key of ['allOf', 'anyOf', 'oneOf'] as const) {
		const members = value[key];
		if (members) next[key] = members.map((m) => transform(m, flag, names));
	}

	const additional = value.additionalProperties;
	if (additional && typeof additional === 'object') {
		next.additionalProperties = transform(
			additional as SchemaObject,
			flag,
			names
		);
	}

	return next;
}

function transformMedia(
	media: MediaTypeObject[],
	flag: Flag,
	names: Map<string, string>
): MediaTypeObject[] {
	return media.map((entry) =>
		entry.schema
			? { ...entry, schema: transform(entry.schema, flag, names) }
			: entry
	);
}

function transformOperation(
	operation: OperationObject,
	input: Map<string, string>,
	output: Map<string, string>
): OperationObject {
	return {
		...operation,
		...(operation.requestBody
			? {
					requestBody: transformMedia(operation.requestBody, 'readOnly', input),
				}
			: {}),
		...(operation.responses
			? { responses: transformMedia(operation.responses, 'writeOnly', output) }
			: {}),
		...(operation.responseTypes
			? {
					responseTypes: Object.fromEntries(
						Object.entries(operation.responseTypes).map(([code, media]) => [
							code,
							transformMedia(media, 'writeOnly', output),
						])
					),
				}
			: {}),
	};
}

/**
 * Add `XxxInput` / `XxxOutput` schema aliases and point operations at them:
 * requests drop `readOnly` properties, responses drop `writeOnly` ones.
 *
 * Existing type names are untouched; variants are only created when the name
 * is free. With no `readOnly` / `writeOnly` in the document this is a no-op.
 */
export function splitReadWrite(parsed: ProviderInitResult): ProviderInitResult {
	const input = buildVariant(parsed.schemas, 'readOnly', 'Input');
	const output = buildVariant(parsed.schemas, 'writeOnly', 'Output');
	if (input.keys.size === 0 && output.keys.size === 0) return parsed;

	const schemas: Record<string, SchemaObject> = { ...parsed.schemas };
	for (const [key, variantKey] of input.keys) {
		schemas[variantKey] = transform(
			parsed.schemas[key],
			'readOnly',
			input.names
		);
	}
	for (const [key, variantKey] of output.keys) {
		schemas[variantKey] = transform(
			parsed.schemas[key],
			'writeOnly',
			output.names
		);
	}

	const apis: PathsObject = Object.fromEntries(
		Object.entries(parsed.apis).map(([path, operations]) => [
			path,
			operations.map((operation) =>
				transformOperation(operation, input.names, output.names)
			),
		])
	);

	return { ...parsed, schemas, apis };
}
