/**
 * Simple represenration for JSON object
 */
export type JSONValue = {
	[K: string]:
		| string
		| number
		| boolean
		| JSONValue
		| (string | number | boolean | JSONValue)[];
};

export enum SchemaType {
	schemas = 'schemas',
	parameters = 'parameters',
	responses = 'responses',
	requestBodies = 'requestBodies',
}

export enum NonArraySchemaType {
	object = 'object',
	string = 'string',
	number = 'number',
	boolean = 'boolean',
	integer = 'integer',
	enum = 'enum',
	file = 'file',
}

export enum ArraySchemaType {
	array = 'array',
}

export enum SchemaFormatType {
	string = 'string',
	number = 'number',
	boolean = 'boolean',
	file = 'file',
	binary = 'binary',
	blob = 'blob',
}

export enum ParameterIn {
	header = 'header',
	body = 'body',
	query = 'query',
	cookie = 'cookie',
	path = 'path',
	formData = 'formData',
}

export interface ReferenceObject {
	$ref: string;
}

/** OpenAPI 3 discriminator: property name plus value → schema ref map. */
export interface DiscriminatorObject {
	propertyName: string;
	mapping?: Record<string, string>;
}

export interface EnumSchemaObject {
	name: string;
	enum: (string | number)[];
}

export interface SingleTypeSchemaObject {
	// eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents
	type: keyof typeof NonArraySchemaType | string;
	/** Explicit union from a JSON Schema `type` array (OpenAPI 3.1). */
	types?: string[];
	/** JSON Schema `nullable` (OpenAPI 3.0) or `null` in a type array. */
	nullable?: boolean;
	/** JSON Schema `const`: the only allowed value. */
	const?: string | number | boolean;
	/** Index signature for objects without fixed properties. */
	additionalProperties?: boolean | SchemaObject;
	description?: string;
	allOf?: SchemaObject[];
	anyOf?: SchemaObject[];
	deprecated?: boolean;
	discriminator?: DiscriminatorObject;
	enum?: (string | number)[];
	format?: keyof typeof SchemaFormatType;
	oneOf?: SchemaObject[];
	properties?: Record<string, SchemaObject>;
	readonly?: boolean;
	/** Present in requests only; omitted from generated response types (OpenAPI `writeOnly`). */
	writeOnly?: boolean;
	/** Present in responses only; omitted from generated request types (OpenAPI `readOnly`). */
	readOnly?: boolean;
	required?: string[] | boolean;
	ref?: string;
	isRef?: boolean;
}

export interface ArrayTypeSchemaObject {
	type: keyof typeof ArraySchemaType;
	items?: SchemaObject;
	required?: boolean;
	nullable?: boolean;
	description?: string;
	ref?: string;
}

export type SchemaObject = SingleTypeSchemaObject | ArrayTypeSchemaObject;

export type ParameterObject = {
	name: string;
	/** Where the parameter is sent. A missing `in` is treated as a body parameter. */
	in?: keyof typeof ParameterIn;
	schema?: SchemaObject;
	required?: boolean;
	description?: string;
	deprecated?: boolean;
	/** OpenAPI serialization style (e.g. `form`, `spaceDelimited`, `pipeDelimited`). */
	style?: string;
	/** Whether array/object values use repeated keys instead of one joined value. */
	explode?: boolean;
	ref?: string;
};

export enum MediaTypes {
	JSON = 'application/json',
	TEXT = 'text',
	IMAGE = 'image',
	AUDIO = 'audio',
	VIDEO = 'video',
}

export type MediaTypeObject = {
	/**
	 * Media type of the payload, e.g. `application/json`,
	 * `multipart/form-data`. Known types keep autocomplete, any other media
	 * type is accepted.
	 */
	type: MediaTypes | `${MediaTypes}` | (string & {});
	schema?: SchemaObject;
};

export type ResponsesObject = Record<string, MediaTypeObject[]>;

export type RequestBodyObject = ResponsesObject;

export enum HttpMethods {
	GET = 'get',
	PUT = 'put',
	POST = 'post',
	DELETE = 'delete',
	OPTIONS = 'options',
	HEAD = 'head',
	PATCH = 'patch',
	TRACE = 'trace',
}

export type SecuritySchemeObject = {
	/** `apiKey`, `http`, `oauth2`, `openIdConnect`, or Swagger 2.0 `basic`. */
	type: string;
	/** HTTP auth scheme (`bearer` / `basic`). */
	scheme?: string;
	/** apiKey location. */
	in?: 'header' | 'query' | 'cookie';
	/** apiKey header/query/cookie name. */
	name?: string;
};

/** A security requirement: scheme name → required scopes. */
export type SecurityRequirementObject = Record<string, string[]>;

export type OperationObject = {
	method: string;
	summary?: string;
	description?: string;
	operationId?: string;
	externalDocs?: { url: string; description?: string }[];
	parameters?: ParameterObject[];
	requestBody?: MediaTypeObject[];
	/** Media type chosen for the function return value (first 2xx). */
	responses: MediaTypeObject[];
	/** Every declared status code, including error responses. */
	responseTypes?: ResponsesObject;
	/** OpenAPI tags (first tag selects the output file in split mode). */
	tags?: string[];
	/** Effective security requirements (operation-level, else document-level). */
	security?: SecurityRequirementObject[];
	deprecated?: boolean;
};

export type PathObject = {
	ref?: string;
	summary?: string;
	description?: string;
	parameters?: ParameterObject[];
} & Partial<Record<HttpMethods, OperationObject>>;

export type PathsObject = Record<string, OperationObject[]>;

export type FetchDocRequestInit = {
	method?: string;
	body?: string | FormData;
	headers?: Record<string, string>;
	/**
	 * Skip TLS certificate verification when fetching the spec.
	 * Only use this for trusted local/self-signed endpoints.
	 */
	insecure?: boolean;
	/** Milliseconds to wait for response headers (undici). */
	headersTimeout?: number;
	/** Milliseconds to wait for the response body (undici). */
	bodyTimeout?: number;
};

export enum Adaptors {
	fetch = 'fetch',
	axios = 'axios',
}

/**
 * How generated clients handle non-2xx responses.
 *
 * - `throw`  — reject with an error carrying `status` and `body`.
 * - `result` — resolve a `{ ok, status, data | error }` discriminated union.
 *
 * Omitted keeps the adaptor's current behaviour (fetch returns the response
 * as-is; axios rejects on non-2xx).
 */
export type ErrorMode = 'throw' | 'result';

/** Output layout: one file for everything, or one file per OpenAPI tag. */
export type SplitBy = 'tag';

export type ProviderInitOptions = {
	docURL: string;
	output: string;
	baseURL?: string;
	importClientSource?: string;
	requestOptions?: FetchDocRequestInit;
	verbose?: boolean;
	/** Suppress informational log lines so stdout stays machine-readable. */
	silent?: boolean;
	adaptor?: keyof typeof Adaptors;
	/** How generated clients handle non-2xx responses (default: leave as-is). */
	errorMode?: ErrorMode;
	/** Split output into one file per tag (default: single file). */
	splitBy?: SplitBy;
	/** Keep only operations carrying at least one of these tags. */
	includeTags?: string[];
	/** Drop operations carrying any of these tags. */
	excludeTags?: string[];
	/** Keep only paths starting with one of these prefixes. */
	includePaths?: string[];
	/** Drop paths starting with one of these prefixes. */
	excludePaths?: string[];
};

export interface ProviderInitResult {
	readonly enums: EnumSchemaObject[];
	readonly schemas: Record<string, SchemaObject>;
	readonly parameters: Record<string, ParameterObject>;
	readonly responses: Record<string, ResponsesObject>;
	readonly requestBodies: Record<string, RequestBodyObject>;
	readonly securitySchemes: Record<string, SecuritySchemeObject>;
	readonly apis: PathsObject;
}
