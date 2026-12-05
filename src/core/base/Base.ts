/**
 * @file Base class implementation
 * @author wp.l
 * @description Base utility class providing common methods for code generation and API handling
 */

import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { Agent, request } from 'undici';
import { parse as parseYaml } from 'yaml';
import { typescriptKeywords } from '../constants/keywords.js';
import { createErrors } from '../errors.js';
import type {
	EnumSchemaObject,
	FetchDocRequestInit,
	ReferenceObject,
	SchemaObject,
	SingleTypeSchemaObject,
} from '../interface.js';
import { MediaTypes } from '../interface.js';

/**
 * Represents success HTTP status codes.
 * Each key is a string representation of a success HTTP status code.
 */
export const SuccessHttpStatusCode = {
	'200': '200', // OK
	'201': '201', // Created
	'202': '202', // Accepted
	'203': '203', // Non-Authoritative Information
	'204': '204', // No Content
	'205': '205', // Reset Content
	'206': '206', // Partial Content
	'207': '207', // Multi_Status
	'208': '208', // Already_Reported
	'226': '226', // IM Used
};

/**
 * Base abstract class providing common utility methods.
 */
export abstract class Base {
	protected constructor() {
		if (new.target === Base) {
			throw new Error('Cannot instantiate abstract class');
		}
	}

	/**
	 * Converts a reference string to a meaningful name.
	 * @param ref - The reference string to process.
	 * @param [doc] - Optional document reference for context.
	 * @returns - The processed name.
	 */
	static ref2name(ref: string, doc?: any): string {
		const paths = ref.replace(/^#/, '').split('/').filter(Boolean);

		if (!doc) {
			return paths.slice(-1)[0];
		}

		let temporary = doc as unknown;
		let lastPath = '';
		for (const path of paths) {
			// For handling path prefix with ~1
			const adjustedPath = path.replaceAll('~1', '/');
			temporary = (temporary as Record<string, any>)[adjustedPath];
			lastPath = adjustedPath;
		}

		if (!temporary) {
			return 'unknown';
		}

		return (temporary as unknown as { $ref: string }).$ref
			? Base.ref2name((temporary as unknown as { $ref: string }).$ref, doc)
			: lastPath;
	}

	/**
	 * Converts an API path to a function name.
	 * @param path - The API endpoint path.
	 * @param [method] - The HTTP method (e.g., GET, POST).
	 * @param [operationId] - Unique identifier for the operation.
	 * @returns - The generated function name.
	 */
	static pathToFnName(path: string, method?: string, operationId?: string) {
		let name = '';
		let keywordProtected = false;
		if (operationId) {
			// Detect TS-keyword protection: if the raw input (before normalize)
			// was a TS keyword, normalize appends '_' (e.g. 'delete' → 'delete_').
			keywordProtected = typescriptKeywords.has(operationId);
			name = Base.camelCase(Base.normalize(operationId));
		}
		if (!name) {
			keywordProtected = typescriptKeywords.has(path);
			name = Base.camelCase(Base.normalize(path));
		}
		// camelCase drops the trailing '_' that normalize added for keyword
		// protection. Re-append it so the generated identifier stays legal.
		if (keywordProtected && !name.endsWith('_')) {
			name = `${name}_`;
		}

		const suffix = method
			? Base.capitalize(Base.upperCamelCase(`using_${method}`))
			: '';

		return name + suffix;
	}

	/**
	 * Converts arbitrary text into a legal TypeScript variable identifier.
	 * Keywords keep the `_` suffix that `normalize` adds, since `camelCase`
	 * would otherwise strip it and emit a reserved word.
	 * @param text - Input text.
	 * @returns - A legal identifier.
	 */
	static toIdentifier(text: string): string {
		const name = Base.camelCase(Base.normalize(text));
		return typescriptKeywords.has(name) ? `${name}_` : name;
	}

	/**
	 * Normalizes a string by replacing special characters and avoiding TypeScript keywords.
	 * @param text - Input text to normalize.
	 * @returns - The normalized string.
	 */
	static normalize(text: string) {
		if (typescriptKeywords.has(text)) {
			text += '_';
		}
		return (
			text
				// Collapse `...` FIRST so the per-char replacement below doesn't
				// turn each '.' into '_' and miss the `...` pattern.
				.replaceAll('...', '')
				.replace(/[/\-_{}():\s`,*<>$#.]/gm, '_')
				.replace(/^\d/gm, '')
		);
	}

	/**
	 * Map a request body media type to a stable function-name suffix.
	 *
	 * Used to disambiguate sibling operations sharing the same path+method
	 * but different request body media types. The result is appended (in
	 * upperCamelCase) to the operation's base function name.
	 *
	 * Known types are mapped to short, human-readable names. Unknown types
	 * fall back to `camelCase(normalize(<sub-type>))`.
	 *
	 * @param mediaType - The OpenAPI media type (e.g. `application/json`).
	 * @returns - The suffix without leading underscore, or empty string.
	 */
	static mediaTypeToSuffix(mediaType: string): string {
		const known: Record<string, string> = {
			'application/json': 'Json',
			'multipart/form-data': 'FormData',
			'application/x-www-form-urlencoded': 'FormUrlencoded',
			'application/octet-stream': 'OctetStream',
			'text/plain': 'Text',
			'text/html': 'Html',
			'application/xml': 'Xml',
			'text/xml': 'Xml',
		};
		const normalized = mediaType.toLowerCase().split(';')[0]?.trim() ?? '';
		if (known[normalized]) return known[normalized];
		const sub = normalized.split('/')[1];
		if (!sub || sub === '*' || normalized === '*/*' || normalized === '') {
			return '';
		}
		return Base.upperCamelCase(Base.normalize(sub));
	}

	/**
	 * Capitalizes the first character of a string.
	 * @param text - Input string.
	 * @returns - Capitalized string.
	 */
	static capitalize(text: string) {
		text = text.trim();
		return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
	}

	/**
	 * Converts a string to camelCase.
	 * @param text - Input string.
	 * @returns - CamelCase string.
	 */
	static camelCase(text: string) {
		text = text.trim();
		const parts = text.split('_').filter(Boolean);
		while (parts[0]?.match(/^\d/)) {
			parts.shift();
		}
		return parts
			.map((t, index) => (index === 0 ? t : Base.capitalize(t)))
			.join('');
	}

	/**
	 * Converts a string to UpperCamelCase.
	 * @param text - Input string.
	 * @returns - UpperCamelCase string.
	 */
	static upperCamelCase(text: string) {
		return Base.normalize(text)
			.replaceAll('...', '')
			.split('_')
			.filter(Boolean)
			.map((part) => (part.match(/^\d/) ? `N${part}` : Base.capitalize(part)))
			.join('');
	}

	/**
	 * Classify a spec location string into a transport + source pair.
	 *
	 * Returns:
	 * - `{ transport: 'file', source }` when `input` looks like a local
	 *   filesystem path (`file://...`, POSIX absolute, Windows absolute).
	 * - `{ transport: 'http', source }` for `http(s)://...` URLs.
	 *
	 * Relative paths are treated as `http` so that callers (CLI / Vite
	 * plugin) must resolve them against cwd first. This makes intent
	 * explicit and avoids accidentally reading from process.cwd().
	 */
	static resolveSpecURL(input: string): {
		transport: 'file' | 'http';
		source: string;
	} {
		if (input.startsWith('file://')) {
			// Strip the `file://` scheme. For a POSIX absolute path the URL
			// is `file:///abs/path` — after stripping `file://` we are left
			// with the correct absolute path `/abs/path`. For Windows the
			// URL is `file:///C:/spec.json`, which after stripping is
			// `/C:/spec.json`; drop the leading slash so the drive-letter
			// path is the canonical form.
			const stripped = input.replace(/^file:\/\//, '');
			return {
				transport: 'file',
				source: /^\/[A-Za-z]:/.test(stripped) ? stripped.slice(1) : stripped,
			};
		}

		// POSIX absolute path
		if (input.startsWith('/')) return { transport: 'file', source: input };
		// Windows absolute path (e.g. `C:\spec.json` or `C:/spec.json`)
		if (/^[A-Za-z]:[\\/]/.test(input))
			return { transport: 'file', source: input };

		return { transport: 'http', source: input };
	}

	/**
	 * Read and parse a local OpenAPI document from the filesystem.
	 *
	 * @param filePath - Absolute filesystem path to the spec.
	 * @returns - A promise resolving to the parsed document.
	 */
	private static async readLocalDoc<T = unknown>(filePath: string): Promise<T> {
		let raw: string;
		try {
			raw = await readFile(filePath, 'utf8');
		} catch (error) {
			if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
				throw createErrors.specNotFound(filePath, error as Error);
			}
			throw new Error(
				`Failed to read OpenAPI spec from ${filePath}: ${
					error instanceof Error ? error.message : String(error)
				}`
			);
		}

		return Base.parseDoc<T>(raw, filePath);
	}

	/**
	 * Parses an OpenAPI document from JSON or YAML text.
	 *
	 * JSON is attempted first for a clearer syntax error on JSON files; YAML
	 * then handles `.yaml` / `.yml` specs. Any failure is reported as
	 * `E_SPEC_PARSE_FAILED` with the source path attached.
	 *
	 * @param raw - Raw spec content.
	 * @param source - Path or URL used in error messages.
	 * @returns - The parsed document.
	 */
	static parseDoc<T = unknown>(raw: string, source: string): T {
		let parsed: unknown;
		try {
			parsed = JSON.parse(raw);
		} catch {
			try {
				parsed = parseYaml(raw);
			} catch (error) {
				throw createErrors.specParseFailed(
					source,
					undefined,
					undefined,
					error as Error
				);
			}
		}

		if (parsed === null || typeof parsed !== 'object') {
			throw createErrors.specParseFailed(
				source,
				undefined,
				undefined,
				new Error('Spec must be a JSON or YAML object')
			);
		}

		return parsed as T;
	}

	/**
	 * Fetches documentation from a given URL.
	 *
	 * Supports three transport modes:
	 * - `file://...` URLs  → read from filesystem (JSON or YAML)
	 * - absolute filesystem paths → read from filesystem (JSON or YAML)
	 * - `http(s)://...` URLs (and unrecognised inputs like relative paths)
	 *   → fetched via undici (existing behavior)
	 *
	 * Callers should pass an already-resolved absolute path or URL. Relative
	 * paths fall through to undici by design — CLI / Vite plugin should
	 * resolve them against cwd first.
	 *
	 * @param url - The URL or filesystem path to fetch the documentation from.
	 * @param requestInit - Additional request parameters (only used for http(s)).
	 *   TLS certificates are verified by default; set `insecure: true` to opt out.
	 * @returns - A promise resolving to the fetched documentation data.
	 */
	static async fetchDoc<T = unknown>(
		url: string,
		requestInit: FetchDocRequestInit = {}
	): Promise<T> {
		const { transport, source } = Base.resolveSpecURL(url);
		if (transport === 'file') {
			return Base.readLocalDoc<T>(source);
		}

		const { insecure = false, ...init } = requestInit;
		const { body, statusCode } = await request(source, {
			method: 'GET',
			...(insecure
				? { dispatcher: new Agent({ connect: { rejectUnauthorized: false } }) }
				: {}),
			...init,
			// undici 7.30 types `body` with its own FormData, which is not
			// structurally identical to the global one from @types/node.
		} as Parameters<typeof request>[1]);

		if (statusCode >= 400) {
			throw new Error(
				`Failed to fetch OpenAPI documentation from ${source}: HTTP ${statusCode}`
			);
		}

		return Base.parseDoc<T>(await body.text(), source);
	}

	/**
	 * Copies external `$ref` targets (other files or remote URLs) into the root
	 * document and rewrites the refs to local ones. Objects are registered
	 * before their children are walked, so cycles keep working.
	 *
	 * External refs are placed in the component section implied by their
	 * fragment (`schemas` by default); a generated local `$ref` points at the
	 * copy.
	 *
	 * @param doc - Parsed root document (mutated in place).
	 * @param source - Absolute path or URL of the root document.
	 * @param requestInit - Request options for remote refs.
	 * @returns - The same document with external refs resolved.
	 */
	static async bundleExternalRefs<T>(
		doc: T,
		source: string,
		requestInit: FetchDocRequestInit = {}
	): Promise<T> {
		const root = doc as Record<string, any>;
		const isV2 = typeof root.swagger === 'string';
		const rootURL =
			Base.resolveSpecURL(source).transport === 'file'
				? pathToFileURL(source).href
				: source;

		const docs = new Map<string, unknown>([[rootURL, root]]);
		const registered = new Map<string, string>();

		const loadDoc = async (url: string): Promise<unknown> => {
			const cached = docs.get(url);
			if (cached !== undefined) return cached;
			const loaded = await Base.fetchDoc(url, requestInit);
			docs.set(url, loaded);
			return loaded;
		};

		const containerFor = (ref: string) => {
			const section = Base.externalRefSection(ref, isV2);
			if (isV2) {
				root[section] ??= {};
				return {
					record: root[section] as Record<string, unknown>,
					prefix: `#/${section}/`,
				};
			}
			root.components ??= {};
			root.components[section] ??= {};
			return {
				record: root.components[section] as Record<string, unknown>,
				prefix: `#/components/${section}/`,
			};
		};

		const register = async (absolute: string): Promise<string> => {
			const existing = registered.get(absolute);
			if (existing) return existing;

			const hashIndex = absolute.indexOf('#');
			const docURL = hashIndex === -1 ? absolute : absolute.slice(0, hashIndex);
			const fragment = hashIndex === -1 ? '' : absolute.slice(hashIndex);
			const externalDoc = await loadDoc(docURL);
			const { record, prefix } = containerFor(fragment);
			const target = Base.resolveJSONPointer(externalDoc, fragment);
			if (target === undefined) return `${prefix}unknown`;

			const baseName = Base.externalRefName(fragment, docURL);
			let name = baseName;
			let suffix = 2;
			while (name in record) {
				name = `${baseName}${suffix}`;
				suffix++;
			}

			// Register before walking so self-references resolve to this name.
			registered.set(absolute, prefix + name);
			record[name] = target;
			await walk(target, docURL);
			return prefix + name;
		};

		const walk = async (value: unknown, docURL: string): Promise<void> => {
			if (Array.isArray(value)) {
				for (const item of value) await walk(item, docURL);
				return;
			}
			if (value === null || typeof value !== 'object') return;

			const object = value as Record<string, any>;
			if (typeof object.$ref === 'string') {
				const ref: string = object.$ref;
				if (ref.startsWith('#') && docURL === rootURL) return;
				const absolute = ref.startsWith('#')
					? docURL + ref
					: new URL(ref, docURL).href;
				// A remote document must not pull in local files.
				if (
					(docURL.startsWith('http://') || docURL.startsWith('https://')) &&
					!absolute.startsWith('http://') &&
					!absolute.startsWith('https://')
				) {
					throw new Error(
						`Refusing to resolve external $ref from a remote document: ${absolute}`
					);
				}
				object.$ref = await register(absolute);
				return;
			}

			for (const key of Object.keys(object)) {
				await walk(object[key], docURL);
			}
		};

		await walk(root, rootURL);
		return doc;
	}

	/** Component section an external ref belongs to. */
	private static externalRefSection(ref: string, isV2: boolean): string {
		if (isV2) {
			if (ref.includes('/parameters/')) return 'parameters';
			if (ref.includes('/responses/')) return 'responses';
			return 'definitions';
		}
		if (ref.includes('/parameters/')) return 'parameters';
		if (ref.includes('/responses/')) return 'responses';
		if (ref.includes('/requestBodies/')) return 'requestBodies';
		return 'schemas';
	}

	/** Local component name derived from the ref fragment or file name. */
	private static externalRefName(fragment: string, docURL: string): string {
		const segments = fragment
			.replace(/^#/, '')
			.split('/')
			.filter(Boolean)
			.map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
		let name = segments.at(-1) ?? '';
		if (!name) {
			try {
				name = new URL(docURL).pathname.split('/').pop() ?? '';
			} catch {
				name = '';
			}
		}
		name = name
			.replace(/\.(json|ya?ml)$/i, '')
			.replace(/[^A-Za-z0-9_.-]/g, '_');
		return name || 'External';
	}

	/** Resolves a `#/a/b` JSON pointer inside a parsed document. */
	private static resolveJSONPointer(doc: unknown, fragment: string): unknown {
		if (!fragment) return doc;
		const parts = fragment
			.replace(/^#\/?/, '')
			.split('/')
			.filter(Boolean)
			.map((part) =>
				decodeURIComponent(part).replaceAll('~1', '/').replaceAll('~0', '~')
			);
		let current: unknown = doc;
		for (const part of parts) {
			if (current === null || typeof current !== 'object') return undefined;
			current = (current as Record<string, unknown>)[part];
		}
		return current;
	}

	/**
	 * Determines the media type from a given media type string.
	 * @param mediaType - The media type string to evaluate.
	 * @returns - The matched MediaTypes or null.
	 */
	static getMediaType(mediaType: string): MediaTypes | undefined {
		const mediaTypeValues = Object.values(MediaTypes) as string[];
		const found = mediaTypeValues.find((type) => mediaType.includes(type));
		return found as MediaTypes | undefined;
	}

	/**
	 * Checks if a schema is a valid enum type that isn't boolean.
	 * @param a - The schema object to evaluate.
	 * @returns - True if the schema is a valid non-boolean enum.
	 */
	static isValidEnumType(a: SchemaObject) {
		return a.type !== 'boolean' && !Base.isBooleanEnum(a);
	}

	/**
	 * Checks if a schema represents a boolean enum.
	 * @param a - The schema object to evaluate.
	 * @returns - True if the schema is a boolean enum.
	 */
	static isBooleanEnum(a: SchemaObject) {
		return (
			a.type === 'boolean' ||
			!!(a as SingleTypeSchemaObject).enum?.some(
				(member) => typeof member === 'boolean'
			)
		);
	}

	/**
	 * Checks if two enum schemas are identical.
	 * @param a - First enum schema to compare.
	 * @param b - Second enum schema to compare.
	 * @returns - True if the enums are identical.
	 */
	private static isSameEnum(a: EnumSchemaObject, b: EnumSchemaObject) {
		return (
			a.enum.length === b.enum.length &&
			a.enum.sort().every((v, index) => v === b.enum.sort()[index])
		);
	}

	/**
	 * Filters out duplicate enum schemas from an array.
	 * @param enums - Array of enum schemas to process.
	 * @returns - Array of unique enum schemas.
	 */
	static uniqueEnums(enums: EnumSchemaObject[]): EnumSchemaObject[] {
		const enumMap = new Map<string, Set<string | number>>();

		for (const e of enums) {
			const existing = enumMap.get(e.name);
			if (existing) {
				// Merge enum values with the same name
				for (const value of e.enum) {
					existing.add(value);
				}
			} else {
				enumMap.set(e.name, new Set(e.enum));
			}
		}

		// Convert back to array
		return Array.from(enumMap.entries()).map(([name, values]) => ({
			name,
			enum: Array.from(values),
		}));
	}

	/**
	 * Finds the first occurrence of a matching enum schema in an array.
	 * @param a - The enum schema to find.
	 * @param enums - Array of enum schemas to search.
	 * @returns - The found schema or undefined.
	 */
	static findSameSchema(a: EnumSchemaObject, enums: EnumSchemaObject[]) {
		return enums.find((b) => Base.isSameEnum(b, a));
	}

	/**
	 * Checks if an object is a reference object.
	 * @param schema - The object to check.
	 * @returns - True if the object is a reference.
	 */

	static isRef(schema: unknown): schema is ReferenceObject {
		return (
			typeof schema === 'object' &&
			schema !== null &&
			'$ref' in schema &&
			typeof (schema as Record<string, unknown>).$ref === 'string'
		);
	}
}
