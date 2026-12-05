/* eslint-disable unicorn/filename-case */

import type { OpenAPIV3_1 } from 'openapi-types';
import type {
	EnumSchemaObject,
	MediaTypeObject,
	MediaTypes,
	OperationObject,
	ParameterIn,
	ParameterObject,
	SchemaFormatType,
	SchemaObject,
	SecuritySchemeObject,
} from '../core/index.js';
import { Base, HttpMethods, NonArraySchemaType } from '../core/index.js';

export class V3_1 {
	doc!: OpenAPIV3_1.Document;

	constructor(doc: OpenAPIV3_1.Document) {
		this.doc = doc;
	}

	/**
	 * Resolves a path $ref to the actual path object.
	 */
	private resolvePathRef($ref: string): OpenAPIV3_1.PathItemObject | undefined {
		const refName = Base.ref2name($ref, this.doc);
		return this.doc.paths?.[refName];
	}

	/**
	 * Is array schema.
	 */
	private isOpenAPIArraySchema(
		schema: OpenAPIV3_1.SchemaObject
	): schema is OpenAPIV3_1.ArraySchemaObject {
		if (typeof schema !== 'object') return false;
		return (
			schema.type === 'array' ||
			(Array.isArray(schema.type) && schema.type.includes('array'))
		);
	}

	/**
	 * OpenAPI schema to base schema.
	 */
	private getSchemaByRef(
		schema: OpenAPIV3_1.SchemaObject | OpenAPIV3_1.ReferenceObject,
		reserveRef = false,
		enums: EnumSchemaObject[] = [],
		upLevelSchemaKey = ''
	): SchemaObject {
		let refName = '';
		if (Base.isRef(schema)) {
			const upperRefName = Base.upperCamelCase(Base.ref2name(schema.$ref));
			refName = upperRefName;
			if (reserveRef) {
				return {
					type: upLevelSchemaKey + refName,
				};
			}

			if (!this.doc.components) {
				this.doc.components = {
					schemas: {},
				};
			}

			const resolvedSchema =
				this.doc.components.schemas?.[Base.ref2name(schema.$ref, this.doc)];
			if (!resolvedSchema) {
				throw new Error(`Schema reference not found: ${refName}`);
			}
			schema = resolvedSchema;
		}

		return this.toBaseSchema(schema, enums, '', upLevelSchemaKey + refName);
	}

	/**
	 * OpenAPI parameter to base parameter.
	 */
	private getParameterByRef(
		schema: OpenAPIV3_1.ParameterObject | OpenAPIV3_1.ReferenceObject,
		enums: EnumSchemaObject[] = [],
		upLevelSchemaKey = ''
	): ParameterObject {
		if (Base.isRef(schema)) {
			schema = this.doc.components?.parameters?.[
				Base.ref2name(schema.$ref, this.doc)
			] as OpenAPIV3_1.ParameterObject;
		}

		const {
			name,
			required,
			deprecated,
			description,
			schema: parameterSchema,
		} = schema;

		if (
			parameterSchema &&
			!Base.isRef(parameterSchema) &&
			parameterSchema.enum
		) {
			const type =
				Base.upperCamelCase(Base.normalize(upLevelSchemaKey)) +
				Base.upperCamelCase(Base.normalize(name));

			const enumSchema = {
				name: type,
				enum: [...new Set(parameterSchema.enum as (string | number)[])],
			};

			const sameEnum = Base.findSameSchema(enumSchema, enums);

			if (
				!sameEnum &&
				Base.isValidEnumType(parameterSchema as unknown as SchemaObject)
			) {
				enums.push(enumSchema);
			}

			return {
				name,
				required,
				description,
				deprecated,
				in: schema.in as ParameterIn,
				schema: {
					type: sameEnum?.name ?? type,
				},
				style: schema.style,
				explode: schema.explode,
			};
		}

		return {
			name,
			required,
			description,
			deprecated,
			in: schema.in as ParameterIn,
			style: schema.style,
			explode: schema.explode,
			schema:
				schema.schema &&
				this.getSchemaByRef(
					schema.schema,
					false,
					enums,
					upLevelSchemaKey + Base.capitalize(name)
				),
		};
	}

	/**
	 * OpenAPI schema to base response
	 */
	private getResponseByRef(
		schema: OpenAPIV3_1.ResponseObject | OpenAPIV3_1.ReferenceObject,
		enums: EnumSchemaObject[] = []
	): MediaTypeObject[] {
		if (Base.isRef(schema)) {
			schema = this.doc.components?.responses?.[
				Base.ref2name(schema.$ref, this.doc)
			] as OpenAPIV3_1.ResponseObject;
		}

		const { content = {} } = schema;

		return Object.keys(content).map((c) => ({
			type: c as MediaTypes,
			schema:
				content[c].schema &&
				this.getSchemaByRef(content[c].schema, true, enums),
		}));
	}

	/**
	 * OpenAPI schema to requestBody.
	 */
	private getRequestBodyByRef(
		schema: OpenAPIV3_1.RequestBodyObject | OpenAPIV3_1.ReferenceObject,
		enums: EnumSchemaObject[] = []
	): MediaTypeObject[] {
		if (Base.isRef(schema)) {
			schema = this.doc.components?.requestBodies?.[
				Base.ref2name(schema.$ref, this.doc)
			] as OpenAPIV3_1.RequestBodyObject;
		}

		const { content = {} } = schema;

		return Object.keys(content).map((c) => ({
			type: c as MediaTypes,
			schema:
				content[c].schema &&
				this.getSchemaByRef(content[c].schema, true, enums),
		}));
	}

	/**
	 * Transform all OpenAPI schema to Base Schema
	 */
	private toBaseSchema(
		schema: OpenAPIV3_1.SchemaObject | OpenAPIV3_1.ReferenceObject | undefined,
		enums: EnumSchemaObject[] = [],
		schemaKey = '',
		upLevelSchemaKey = ''
	): SchemaObject {
		if (!schema) {
			return {
				type: 'unknown',
			};
		}

		if (Base.isRef(schema)) {
			return this.getSchemaByRef(schema, true);
		}

		if (this.isOpenAPIArraySchema(schema)) {
			const { description, items, required } = schema;
			const rawType = schema.type as unknown;

			return {
				type: 'array',
				nullable: Array.isArray(rawType) && rawType.includes('null'),
				required: !!required,
				description,
				items: this.toBaseSchema(items, enums, schemaKey, upLevelSchemaKey),
			};
		} else {
			const {
				required = [],
				allOf,
				anyOf,
				description,
				deprecated,
				discriminator,
				enum: enum_,
				format,
				oneOf,
				properties = {},
				const: constValue,
				additionalProperties,
			} = schema;
			const rawType = schema.type as unknown;
			const typeArray = Array.isArray(rawType)
				? (rawType as string[]).filter((t) => t !== 'null')
				: undefined;
			let type = Array.isArray(rawType)
				? (typeArray?.[0] as string | undefined)
				: (schema.type as string | undefined);
			const nullableByType = Array.isArray(rawType) && rawType.includes('null');

			if (constValue !== undefined) {
				return {
					type:
						typeof constValue === 'number'
							? NonArraySchemaType.number
							: typeof constValue === 'boolean'
								? NonArraySchemaType.boolean
								: NonArraySchemaType.string,
					const: constValue,
					required,
					description,
					deprecated,
				};
			}

			if (enum_ && type !== 'boolean') {
				const name =
					Base.upperCamelCase(Base.normalize(upLevelSchemaKey)) +
						Base.upperCamelCase(Base.normalize(schemaKey)) ||
					`Enum${Base.upperCamelCase(Base.normalize(enum_.join('_')))}`;

				const enumObject = {
					name,
					enum: [...new Set(enum_ as (string | number)[])],
				};

				const sameObject = Base.findSameSchema(enumObject, enums);

				if (
					!sameObject &&
					Base.isValidEnumType(schema as unknown as SchemaObject)
				) {
					enums.push(enumObject);
				}

				return {
					type: sameObject
						? sameObject.name
						: Base.isBooleanEnum(schema as unknown as SchemaObject)
							? 'boolean'
							: enumObject.name,
					nullable: nullableByType,
					required,
					description,
					deprecated,
				};
			}

			if (type === undefined && Object.keys(properties).length > 0) {
				type = NonArraySchemaType.object;
			}

			return {
				type: type as unknown as NonArraySchemaType,
				types: typeArray,
				nullable: nullableByType,
				const: constValue as string | number | boolean | undefined,
				additionalProperties:
					additionalProperties && typeof additionalProperties === 'object'
						? this.toBaseSchema(additionalProperties, enums)
						: additionalProperties,
				required,
				description,
				deprecated,
				discriminator,
				enum: enum_,
				format: format as unknown as SchemaFormatType,
				readOnly: schema.readOnly,
				writeOnly: schema.writeOnly,
				allOf: allOf?.map((s) =>
					Base.isRef(s)
						? {
								...s,
								ref: s.$ref,
								type: Base.capitalize(Base.ref2name(s.$ref, this.doc)),
							}
						: this.toBaseSchema(s, enums)
				),
				anyOf: anyOf?.map((s) =>
					Base.isRef(s)
						? {
								...s,
								ref: s.$ref,
								type: Base.capitalize(Base.ref2name(s.$ref, this.doc)),
							}
						: this.toBaseSchema(s, enums)
				),
				oneOf: oneOf?.map((s) =>
					Base.isRef(s)
						? {
								...s,
								ref: s.$ref,
								type: Base.capitalize(Base.ref2name(s.$ref, this.doc)),
							}
						: this.toBaseSchema(s, enums)
				),
				properties: Object.keys(properties).reduce((acc, p) => {
					const propSchema = properties[p];
					return {
						...acc,
						[p]: Base.isRef(propSchema)
							? {
									type: Base.capitalize(
										Base.ref2name(propSchema.$ref, this.doc)
									),
									isRef: true,
								}
							: this.toBaseSchema(propSchema, enums, p, upLevelSchemaKey),
					};
				}, {}),
			};
		}
	}

	public init() {
		const { components = {}, paths = {}, security = [] } = this.doc;
		const enums: EnumSchemaObject[] = [];
		const {
			requestBodies = {},
			responses = {},
			parameters = {},
			schemas = {},
			securitySchemes = {},
		} = components;

		const schemas_ = Object.keys(schemas).reduce((acc, key) => {
			const schema = schemas[key];

			return {
				...acc,
				[key]: this.getSchemaByRef(schema, false, enums, key),
			};
		}, {});

		const parameters_ = Object.keys(parameters).reduce((acc, key) => {
			const parameter = parameters[key];

			return {
				...acc,
				[key]: this.getParameterByRef(parameter, enums, key),
			};
		}, {});

		const responses_ = Object.keys(responses).reduce((acc, key) => {
			const response = responses[key];

			return {
				...acc,
				[key]: this.getResponseByRef(response, enums),
			};
		}, {});

		const requestBodies_ = Object.keys(requestBodies).reduce((acc, key) => {
			const requestBody = requestBodies[key];

			return {
				...acc,
				[key]: this.getRequestBodyByRef(requestBody, enums),
			};
		}, {});

		const apis = Object.keys(paths).reduce((acc, path) => {
			let pathObject = paths[path] ?? {};

			// Handle path-level $ref
			if (pathObject.$ref) {
				const resolved = this.resolvePathRef(pathObject.$ref);
				if (resolved) {
					pathObject = resolved;
				}
			}

			const { parameters = [], description, summary } = pathObject;
			const methodApis: OperationObject[] = [];

			Object.values(HttpMethods).forEach((method) => {
				const methodObject = pathObject[method as OpenAPIV3_1.HttpMethods];

				if (methodObject) {
					const {
						deprecated,
						operationId,
						summary: summary_,
						description: description_,
						responses = {},
						requestBody = { content: {} },
					} = methodObject;
					const { parameters: parameters_ = [] } = methodObject;
					const baseParameters = [...parameters, ...parameters_].map(
						(parameter) => this.getParameterByRef(parameter, enums)
					);
					const baseRequestBody = this.getRequestBodyByRef(requestBody, enums);
					const uniqueParameterName = [
						...new Set(baseParameters.map((p) => p.name)),
					];

					if (Object.keys(responses).length === 0) {
						Object.assign(responses, {
							200: {
								description: 'Successful response',
							},
						});
					}
					const httpCodes = Object.keys(responses).filter(
						(code) => code in responses
					);
					const responseTypes = Object.fromEntries(
						httpCodes.map((code) => [
							code,
							this.getResponseByRef(responses[code], enums),
						])
					) as Record<string, MediaTypeObject[]>;
					const successCode =
						httpCodes.find((code) => /^2\d\d$/.test(code)) ?? httpCodes[0];

					methodApis.push({
						method,
						operationId,
						summary: summary_ ?? summary,
						description: description_ ?? description,
						deprecated: deprecated,
						parameters: uniqueParameterName
							.map((name) => baseParameters.find((p) => p.name === name))
							.filter((p): p is ParameterObject => p !== undefined),
						responses: responseTypes[successCode] ?? [],
						responseTypes,
						tags: methodObject.tags,
						security: methodObject.security ?? security,
						requestBody: baseRequestBody,
					});
				}
			});

			return {
				...acc,
				[path]: methodApis,
			};
		}, {});

		return {
			enums: Base.uniqueEnums(enums),
			schemas: schemas_,
			responses: responses_,
			parameters: parameters_,
			requestBodies: requestBodies_,
			securitySchemes: securitySchemes as unknown as Record<
				string,
				SecuritySchemeObject
			>,
			apis,
		};
	}
}
