/* eslint-disable @typescript-eslint/no-unsafe-enum-comparison */
/* eslint-disable no-case-declarations */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { format } from 'prettier';
import type {
	BindingElement,
	Block,
	Expression,
	Node,
	ParameterDeclaration,
	PropertySignature,
	Statement,
	TypeNode,
	TypeReferenceNode,
} from 'typescript';
import {
	addSyntheticLeadingComment,
	createPrinter,
	EmitHint,
	isEnumDeclaration,
	isInterfaceDeclaration,
	isTypeAliasDeclaration,
	NodeFlags,
	ScriptTarget,
	SyntaxKind,
	factory as t,
} from 'typescript';
import type {
	Adapter,
	AuthArgument,
	AuthInjection,
	BodyKind,
	RequestControl,
} from '../base/Adaptor.js';
import { authAccess } from '../base/Adaptor.js';
import { Base } from '../base/Base.js';
import { createErrors } from '../errors.js';
import type {
	ArrayTypeSchemaObject,
	DiscriminatorObject,
	ErrorMode,
	MediaTypeObject,
	ParameterObject,
	PathsObject,
	ProviderInitOptions,
	ProviderInitResult,
	ResponsesObject,
	SchemaObject,
	SecurityRequirementObject,
	SecuritySchemeObject,
	SingleTypeSchemaObject,
} from '../interface.js';
import {
	ArraySchemaType,
	MediaTypes,
	NonArraySchemaType,
	ParameterIn,
	SchemaFormatType,
} from '../interface.js';
import { createUniqueNameResolver } from './naming.js';

/**
 * Represents a comment object with optional tag and message.
 */
export type CommentObject = {
	tag?: 'deprecated' | 'param' | 'returns';
	comment: string;
	paramName?: string;
	type?: string;
};

/**
 * Array of comment objects to be added to the code.
 */
export type Comments = CommentObject[];

export class Generator {
	/**
	 * Converts an array of TypeScript statements into a formatted string of code.
	 *
	 * @param statements - The array of TypeScript statement nodes.
	 * @returns Formatted code as a string.
	 * @throws {Error} If no valid statements are provided.
	 */
	static toCode(statements: Statement[]): string {
		if (statements.length === 0) {
			return '// No api declaration found.';
		}

		const sourceFile = t.createSourceFile(
			statements,
			t.createToken(SyntaxKind.EndOfFileToken),
			NodeFlags.None
		);

		return createPrinter().printFile(sourceFile);
	}

	static async write(code: string, filepath: string) {
		try {
			await mkdir(dirname(filepath), { recursive: true });
			await writeFile(filepath, code);
		} catch (error) {
			throw createErrors.writeFailed(
				filepath,
				error instanceof Error ? error : new Error(String(error))
			);
		}
	}

	/**
	 * Converts a path string with parameters into a TypeScript template expression.
	 * Handles query parameters and path placeholders.
	 *
	 * @param path - The base path string containing placeholders.
	 * @param parameters - Array of parameter objects defining the parameters.
	 * @param basePath - Optional base path to prepend (default: "").
	 * @returns A TypeScript template expressi
	 */
	static toUrlTemplate(
		path: string,
		parameters: ParameterObject[],
		basePath = '',
		auth?: AuthArgument
	): Expression {
		const pathExpression = Generator.toPathTemplate(path, basePath);
		const queryParameters = parameters.filter(
			(p) => p.in === ParameterIn.query
		);
		const hasAuthQuery = auth?.injections.some(
			(injection) => injection.location === 'query'
		);

		if (queryParameters.length === 0 && !hasAuthQuery) {
			return pathExpression;
		}

		return t.createBinaryExpression(
			pathExpression,
			t.createToken(SyntaxKind.PlusToken),
			Generator.toQueryStringExpression(queryParameters, auth)
		);
	}

	/**
	 * Builds the path part of a URL, encoding every `{param}` interpolation.
	 */
	private static toPathTemplate(path: string, basePath: string): Expression {
		const pathSegments = path.replaceAll('{', '${').split('$').filter(Boolean);

		if (pathSegments.length === 1) {
			return t.createNoSubstitutionTemplateLiteral(basePath + path);
		}

		return t.createTemplateExpression(
			t.createTemplateHead(basePath + pathSegments[0]),
			pathSegments.slice(1).map((segment, index) => {
				const match = /^{(.+)}(.+)?/gm.exec(segment);
				const isLastSegment = index === pathSegments.length - 2;

				if (!match) {
					throw new Error(`Invalid path segment: ${segment}`);
				}

				return t.createTemplateSpan(
					t.createCallExpression(
						t.createIdentifier('encodeURIComponent'),
						undefined,
						[
							t.createCallExpression(t.createIdentifier('String'), undefined, [
								t.createIdentifier(Base.toIdentifier(match[1])),
							]),
						]
					),
					!isLastSegment
						? t.createTemplateMiddle(match[2])
						: t.createTemplateTail(match[2] || '')
				);
			})
		);
	}

	/**
	 * Emits an IIFE that builds a query string, omitting undefined/null
	 * values and honouring array `explode` / delimiter styles.
	 */
	private static toQueryStringExpression(
		parameters: ParameterObject[],
		auth?: AuthArgument
	): Expression {
		const taken = new Set(parameters.map((p) => Base.toIdentifier(p.name)));
		const unique = (base: string) => {
			let name = base;
			let suffix = 2;
			while (taken.has(name)) name = `${base}${suffix++}`;
			taken.add(name);
			return name;
		};
		const qName = unique('q');
		const vName = unique('v');
		const sName = unique('s');

		const statements: Statement[] = [
			t.createVariableStatement(
				undefined,
				t.createVariableDeclarationList(
					[
						t.createVariableDeclaration(
							t.createIdentifier(qName),
							undefined,
							undefined,
							t.createNewExpression(
								t.createIdentifier('URLSearchParams'),
								undefined,
								[]
							)
						),
					],
					NodeFlags.Const
				)
			),
		];

		const append = (name: string | Expression, value: Expression): Statement =>
			t.createExpressionStatement(
				t.createCallExpression(
					t.createPropertyAccessExpression(
						t.createIdentifier(qName),
						t.createIdentifier('append')
					),
					undefined,
					[typeof name === 'string' ? t.createStringLiteral(name) : name, value]
				)
			);

		const stringify = (value: Expression): Expression =>
			t.createCallExpression(t.createIdentifier('String'), undefined, [value]);

		const isNotNull = (value: Expression): Expression =>
			t.createBinaryExpression(
				value,
				t.createToken(SyntaxKind.ExclamationEqualsToken),
				t.createToken(SyntaxKind.NullKeyword)
			);

		for (const parameter of parameters) {
			const id = t.createIdentifier(Base.toIdentifier(parameter.name));
			const isArray = parameter.schema?.type === ArraySchemaType.array;

			if (parameter.style === 'deepObject' && !isArray) {
				// Arbitrary-depth objects: q.append(`name[a][b]`, value).
				const addName = unique('addDeepObject');
				const prefix = t.createIdentifier('prefix');
				const value = t.createIdentifier('value');
				const key = t.createIdentifier('k');
				const entry = t.createIdentifier('v');
				const path = t.createTemplateExpression(t.createTemplateHead(''), [
					t.createTemplateSpan(prefix, t.createTemplateMiddle('[')),
					t.createTemplateSpan(key, t.createTemplateTail(']')),
				]);
				const recurse = t.createCallExpression(
					t.createIdentifier(addName),
					undefined,
					[
						path,
						t.createAsExpression(
							entry,
							t.createTypeReferenceNode(t.createIdentifier('Record'), [
								t.createToken(SyntaxKind.StringKeyword),
								t.createToken(SyntaxKind.UnknownKeyword),
							])
						),
					]
				);
				const forOf = t.createForOfStatement(
					undefined,
					t.createVariableDeclarationList(
						[
							t.createVariableDeclaration(
								t.createArrayBindingPattern([
									t.createBindingElement(undefined, undefined, key),
									t.createBindingElement(undefined, undefined, entry),
								])
							),
						],
						NodeFlags.Const
					),
					t.createCallExpression(
						t.createPropertyAccessExpression(
							t.createIdentifier('Object'),
							t.createIdentifier('entries')
						),
						undefined,
						[value]
					),
					t.createBlock(
						[
							t.createIfStatement(
								t.createBinaryExpression(
									entry,
									t.createToken(SyntaxKind.ExclamationEqualsToken),
									t.createToken(SyntaxKind.NullKeyword)
								),
								t.createBlock(
									[
										t.createIfStatement(
											t.createBinaryExpression(
												t.createTypeOfExpression(entry),
												t.createToken(SyntaxKind.EqualsEqualsEqualsToken),
												t.createStringLiteral('object')
											),
											t.createExpressionStatement(recurse),
											append(path, stringify(entry))
										),
									],
									true
								)
							),
						],
						true
					)
				);
				const declaration = t.createVariableStatement(
					undefined,
					t.createVariableDeclarationList(
						[
							t.createVariableDeclaration(
								t.createIdentifier(addName),
								undefined,
								undefined,
								t.createArrowFunction(
									undefined,
									undefined,
									[
										t.createParameterDeclaration(
											undefined,
											undefined,
											prefix,
											undefined,
											t.createKeywordTypeNode(SyntaxKind.StringKeyword)
										),
										t.createParameterDeclaration(
											undefined,
											undefined,
											value,
											undefined,
											t.createTypeReferenceNode(t.createIdentifier('Record'), [
												t.createToken(SyntaxKind.StringKeyword),
												t.createToken(SyntaxKind.UnknownKeyword),
											])
										),
									],
									undefined,
									t.createToken(SyntaxKind.EqualsGreaterThanToken),
									t.createBlock([forOf], true)
								)
							),
						],
						NodeFlags.Const
					)
				);
				const invoke = t.createExpressionStatement(
					t.createCallExpression(t.createIdentifier(addName), undefined, [
						t.createStringLiteral(parameter.name),
						t.createAsExpression(
							id,
							t.createTypeReferenceNode(t.createIdentifier('Record'), [
								t.createToken(SyntaxKind.StringKeyword),
								t.createToken(SyntaxKind.UnknownKeyword),
							])
						),
					])
				);
				statements.push(
					parameter.required
						? t.createBlock([declaration, invoke], true)
						: t.createIfStatement(
								isNotNull(id),
								t.createBlock([declaration, invoke], true)
							)
				);
				continue;
			}

			if (isArray) {
				const explode =
					parameter.explode ??
					(parameter.style === undefined || parameter.style === 'form');

				if (explode) {
					statements.push(
						t.createForOfStatement(
							undefined,
							t.createVariableDeclarationList(
								[
									t.createVariableDeclaration(
										t.createIdentifier(vName),
										undefined,
										undefined,
										undefined
									),
								],
								NodeFlags.Const
							),
							t.createBinaryExpression(
								id,
								t.createToken(SyntaxKind.QuestionQuestionToken),
								t.createArrayLiteralExpression([])
							),
							t.createBlock(
								[append(parameter.name, stringify(t.createIdentifier(vName)))],
								true
							)
						)
					);
					continue;
				}

				const separator =
					parameter.style === 'spaceDelimited'
						? ' '
						: parameter.style === 'pipeDelimited'
							? '|'
							: ',';
				const join = t.createCallExpression(
					t.createPropertyAccessExpression(id, t.createIdentifier('join')),
					undefined,
					[t.createStringLiteral(separator)]
				);
				statements.push(
					t.createIfStatement(
						isNotNull(id),
						t.createBlock([append(parameter.name, join)], true)
					)
				);
				continue;
			}

			const statement = append(parameter.name, stringify(id));
			statements.push(
				parameter.required
					? statement
					: t.createIfStatement(isNotNull(id), t.createBlock([statement], true))
			);
		}

		if (auth) {
			for (const injection of auth.injections.filter(
				(item) => item.location === 'query'
			)) {
				const access = authAccess(auth, injection.scheme);
				statements.push(
					t.createIfStatement(
						t.createBinaryExpression(
							access,
							t.createToken(SyntaxKind.ExclamationEqualsToken),
							t.createToken(SyntaxKind.NullKeyword)
						),
						t.createBlock([append(injection.name, stringify(access))], true)
					)
				);
			}
		}

		statements.push(
			t.createVariableStatement(
				undefined,
				t.createVariableDeclarationList(
					[
						t.createVariableDeclaration(
							t.createIdentifier(sName),
							undefined,
							undefined,
							t.createCallExpression(
								t.createPropertyAccessExpression(
									t.createIdentifier(qName),
									t.createIdentifier('toString')
								),
								undefined,
								[]
							)
						),
					],
					NodeFlags.Const
				)
			),
			t.createReturnStatement(
				t.createConditionalExpression(
					t.createIdentifier(sName),
					t.createToken(SyntaxKind.QuestionToken),
					t.createTemplateExpression(t.createTemplateHead('?'), [
						t.createTemplateSpan(
							t.createIdentifier(sName),
							t.createTemplateTail('')
						),
					]),
					t.createToken(SyntaxKind.ColonToken),
					t.createStringLiteral('')
				)
			)
		);

		return t.createCallExpression(
			t.createParenthesizedExpression(
				t.createArrowFunction(
					undefined,
					undefined,
					[],
					undefined,
					t.createToken(SyntaxKind.EqualsGreaterThanToken),
					t.createBlock(statements, true)
				)
			),
			undefined,
			[]
		);
	}

	/**
	 * Adds synthetic comments to a TypeScript AST node.
	 *
	 * @param node - The target AST node.
	 * @param comments - Array of comment objects to add.
	 */
	static addComments(node: Node, comments: Comments) {
		if (!Array.isArray(comments) || comments.filter(Boolean).length === 0)
			return;

		const formatComment = (comment: CommentObject): string => {
			if (comment.tag === 'returns') {
				return `* @returns {${comment.type}} ${comment.comment ?? ''}`;
			}
			if (comment.tag === 'param') {
				const typePart = comment.type ? `{${comment.type}} ` : '';
				return comment.comment
					? `* @param ${typePart}${comment.paramName} - ${comment.comment}`
					: `* @param ${typePart}${comment.paramName}`;
			}
			if (comment.tag) {
				return `* @${comment.tag} ${comment.comment ?? ''}`;
			}
			return `* ${comment.comment}`;
		};

		const formattedComments =
			comments
				.map(formatComment)
				.join('\n')
				// `*/` inside a description (e.g. a glob like `release/*/*`)
				// would close the JSDoc block early.
				.replaceAll('*/', '*\\/')
				.trim() + '\n';

		addSyntheticLeadingComment(
			node,
			SyntaxKind.MultiLineCommentTrivia,
			formattedComments,
			true
		);
	}

	/**
	 * Checks if a schema represents a binary type.
	 *
	 * @param schema - The schema object to check.
	 * @returns true if the schema is a binary type, false otherwise.
	 */
	static isBinarySchema(schema: SchemaObject): boolean {
		if (schema.type === 'array') {
			const arraySchema = schema as ArrayTypeSchemaObject;
			return Generator.isBinarySchema(arraySchema.items!);
		}

		const nonArraySchema = schema as SingleTypeSchemaObject;
		return (
			nonArraySchema.format === SchemaFormatType.blob ||
			nonArraySchema.format === SchemaFormatType.binary ||
			nonArraySchema.type === SchemaFormatType.file
		);
	}

	/** Whether a schema is a primitive text part (not binary, ref, or object). */
	static isTextSchema(schema: SchemaObject): boolean {
		if (!schema || (schema as SingleTypeSchemaObject).isRef) return false;
		if (Generator.isBinarySchema(schema)) return false;
		if (schema.type === 'array') {
			const items = (schema as ArrayTypeSchemaObject).items;
			return items ? Generator.isTextSchema(items) : false;
		}
		return (
			schema.type === NonArraySchemaType.string ||
			schema.type === NonArraySchemaType.integer ||
			schema.type === NonArraySchemaType.number ||
			schema.type === NonArraySchemaType.boolean
		);
	}

	static schemaToTypeString(schema: SchemaObject): string {
		if (schema.type === 'array') {
			const arraySchema = schema as ArrayTypeSchemaObject;
			return arraySchema.items
				? `${Generator.schemaToTypeString(arraySchema.items)}[]`
				: 'unknown';
		}
		const singleSchema = schema as SingleTypeSchemaObject;
		if (schema.type === 'string') return 'string';
		if (schema.type === 'number' || schema.type === 'integer') return 'number';
		if (schema.type === 'boolean') return 'boolean';
		if (
			schema.type === 'object' ||
			(schema as SingleTypeSchemaObject).properties
		)
			return 'object';
		if (singleSchema.format === 'binary' || singleSchema.type === 'file')
			return 'Blob';
		if (singleSchema.format === 'blob') return 'Blob';
		if (singleSchema.ref) return singleSchema.ref;
		return 'unknown';
	}

	static generateParamTags(
		parameters: ParameterObject[],
		requestBody?: MediaTypeObject
	): CommentObject[] {
		const tags: CommentObject[] = [];

		for (const p of parameters) {
			const paramName = Base.toIdentifier(p.name);
			let paramType = 'unknown';

			if (p.schema) {
				paramType = Generator.schemaToTypeString(p.schema);
			}

			const isOptional = p.required === false;
			const inPrefix = p.in ? `[${p.in}] ` : '';
			tags.push({
				tag: 'param',
				paramName: paramName,
				type: `${paramType}${isOptional ? ' | undefined' : ''}`,
				comment: `${inPrefix}${p.description?.trim() ?? ''}`,
			});
		}

		if (requestBody?.schema && 'properties' in requestBody.schema) {
			const properties = requestBody.schema.properties as Record<
				string,
				SchemaObject
			>;
			const required = requestBody.schema.required;
			const requiredArray = Array.isArray(required) ? required : [];
			for (const [key, schema] of Object.entries(properties ?? {})) {
				const paramName = `req.${key}`;
				const paramType = Generator.schemaToTypeString(schema);
				const isOptional = !requiredArray.includes(key);
				tags.push({
					tag: 'param',
					paramName: paramName,
					type: `${paramType}${isOptional ? ' | undefined' : ''}`,
					comment: schema.description?.trim() ?? '',
				});
			}
		}

		return tags;
	}

	static toRequestBodyTypeNode(schema: SchemaObject) {
		return t.createParameterDeclaration(
			undefined,
			undefined,
			t.createIdentifier('req'),
			undefined,
			Generator.toTypeNode(schema)
		);
	}

	/**
	 * Narrows a `oneOf` member with its discriminator mapping value:
	 * `Cat & { petType: 'cat' }`.
	 */
	private static discriminatedMember(
		schema: SchemaObject,
		discriminator: DiscriminatorObject
	): TypeNode {
		const node = Generator.toTypeNode(schema);
		const ref = (schema as SingleTypeSchemaObject).ref;
		if (!ref) return node;

		const name = Base.ref2name(ref);
		const value = Object.entries(discriminator.mapping ?? {}).find(
			([, target]) => Base.ref2name(target) === name
		)?.[0];
		if (value === undefined) return node;

		return t.createIntersectionTypeNode([
			node,
			t.createTypeLiteralNode([
				t.createPropertySignature(
					undefined,
					t.createStringLiteral(discriminator.propertyName),
					undefined,
					t.createLiteralTypeNode(t.createStringLiteral(value))
				),
			]),
		]);
	}

	static toTypeNode(schema: SchemaObject): TypeNode {
		if ('const' in schema && schema.const !== undefined) {
			return Generator.toLiteralTypeNode(schema.const);
		}

		const base = Generator.toTypeNodeInner(schema);
		if ((schema as SingleTypeSchemaObject).nullable) {
			return t.createUnionTypeNode([
				base,
				t.createLiteralTypeNode(t.createNull()),
			]);
		}
		return base;
	}

	private static toLiteralTypeNode(value: string | number | boolean): TypeNode {
		if (typeof value === 'string') {
			return t.createLiteralTypeNode(t.createStringLiteral(value));
		}
		if (typeof value === 'number') {
			return t.createLiteralTypeNode(t.createNumericLiteral(value));
		}
		return t.createLiteralTypeNode(value ? t.createTrue() : t.createFalse());
	}

	private static primitiveTypeNode(type: string): TypeNode {
		switch (type) {
			case NonArraySchemaType.string:
				return t.createToken(SyntaxKind.StringKeyword);
			case NonArraySchemaType.integer:
			case NonArraySchemaType.number:
				return t.createToken(SyntaxKind.NumberKeyword);
			case NonArraySchemaType.boolean:
				return t.createToken(SyntaxKind.BooleanKeyword);
			case NonArraySchemaType.object:
				return t.createTypeReferenceNode(t.createIdentifier('Record'), [
					t.createToken(SyntaxKind.StringKeyword),
					t.createToken(SyntaxKind.UnknownKeyword),
				]);
			default:
				return t.createTypeReferenceNode(
					t.createIdentifier(Base.upperCamelCase(type))
				);
		}
	}

	private static toTypeNodeInner(schema: SchemaObject): TypeNode {
		const { type, ref } = schema;

		const unionTypes = (schema as SingleTypeSchemaObject).types;
		if (unionTypes && unionTypes.length > 0) {
			const nodes = Generator.deduplicateTypes(
				unionTypes.map((name) => Generator.primitiveTypeNode(name))
			);
			return nodes.length === 1 ? nodes[0] : t.createUnionTypeNode(nodes);
		}

		if (ref) {
			const identify = Base.ref2name(ref);
			return t.createTypeReferenceNode(
				t.createIdentifier(
					identify === 'unknown' ? identify : Base.upperCamelCase(identify)
				)
			);
		}

		switch (type) {
			case ArraySchemaType.array: {
				const { items } = schema as ArrayTypeSchemaObject;
				return t.createArrayTypeNode(Generator.toTypeNode(items!));
			}
			case NonArraySchemaType.object: {
				const propsCount = Object.keys(schema.properties ?? {}).length;
				const additional = (schema as SingleTypeSchemaObject)
					.additionalProperties;
				const additionalValue =
					additional && additional !== true
						? Generator.toTypeNode(additional)
						: t.createToken(SyntaxKind.UnknownKeyword);
				if (!schema.properties || propsCount === 0) {
					return t.createTypeReferenceNode(t.createIdentifier('Record'), [
						t.createToken(SyntaxKind.StringKeyword),
						additionalValue,
					]);
				}

				const props = Object.keys(schema.properties);
				// A property is required only when listed in the parent
				// schema's `required` array (#44).
				const required = Array.isArray(schema.required) ? schema.required : [];

				const literal = t.createTypeLiteralNode(
					props.map((propKey) => {
						const propSchema = schema.properties![propKey];
						return t.createPropertySignature(
							undefined,
							t.createStringLiteral(propKey),
							required.includes(propKey)
								? undefined
								: t.createToken(SyntaxKind.QuestionToken),
							Generator.toTypeNode(propSchema)
						);
					})
				);

				const additionalProps = (schema as SingleTypeSchemaObject)
					.additionalProperties;
				if (additionalProps === undefined || additionalProps === false) {
					return literal;
				}

				return t.createIntersectionTypeNode([
					literal,
					t.createTypeReferenceNode(t.createIdentifier('Record'), [
						t.createToken(SyntaxKind.StringKeyword),
						additionalProps === true
							? t.createToken(SyntaxKind.UnknownKeyword)
							: Generator.toTypeNode(additionalProps),
					]),
				]);
			}
			case NonArraySchemaType.integer:
			case NonArraySchemaType.number:
				if (schema.enum) {
					const values = schema.enum.filter(
						(value): value is number => typeof value === 'number'
					);
					if (values.length > 0) {
						return t.createUnionTypeNode(
							values.map((value) =>
								t.createLiteralTypeNode(t.createNumericLiteral(value))
							)
						);
					}
				}
				return t.createToken(SyntaxKind.NumberKeyword);
			case NonArraySchemaType.boolean:
				return t.createToken(SyntaxKind.BooleanKeyword);
			case NonArraySchemaType.file:
				return t.createTypeReferenceNode(
					t.createQualifiedName(
						t.createIdentifier('globalThis'),
						t.createIdentifier('Blob')
					)
				);
			default: {
				const {
					format,
					oneOf,
					allOf,
					anyOf,
					type,
					enum: enum_,
				} = schema as SingleTypeSchemaObject;

				switch (format) {
					case SchemaFormatType.number:
						return t.createToken(SyntaxKind.NumberKeyword);
					case SchemaFormatType.string:
						return t.createToken(SyntaxKind.StringKeyword);
					case SchemaFormatType.boolean:
						return t.createToken(SyntaxKind.BooleanKeyword);
					case SchemaFormatType.blob:
					case SchemaFormatType.binary:
						return t.createTypeReferenceNode(
							t.createQualifiedName(
								t.createIdentifier('globalThis'),
								t.createIdentifier('Blob')
							)
						);
					default:
				}

				if (enum_) {
					const values = enum_.filter(
						(value): value is string => typeof value === 'string'
					);
					if (values.length > 0) {
						return t.createUnionTypeNode(
							values.map((value) =>
								t.createLiteralTypeNode(t.createStringLiteral(value))
							)
						);
					}
				}

				if (type === NonArraySchemaType.string) {
					return t.createToken(SyntaxKind.StringKeyword);
				}

				if (oneOf) {
					const discriminator = (schema as SingleTypeSchemaObject)
						.discriminator;
					if (discriminator?.mapping) {
						return t.createUnionTypeNode(
							Generator.deduplicateTypes(
								oneOf.map((member) =>
									Generator.discriminatedMember(member, discriminator)
								)
							)
						);
					}
					const uniqueTypes = Generator.deduplicateTypes(
						oneOf.map((s) => Generator.toTypeNode(s))
					);
					return t.createUnionTypeNode(uniqueTypes);
				}

				if (anyOf) {
					const uniqueTypes = Generator.deduplicateTypes(
						anyOf.map((s) => Generator.toTypeNode(s))
					);
					return t.createUnionTypeNode(uniqueTypes);
				}

				if (allOf) {
					return t.createIntersectionTypeNode(
						allOf.map((schema) => Generator.toTypeNode(schema))
					);
				}

				if (type && typeof type === 'string') {
					return t.createTypeReferenceNode(
						type !== 'unknown' && type !== 'null'
							? t.createIdentifier(Base.upperCamelCase(type))
							: type
					);
				}
			}
		}

		return t.createToken(SyntaxKind.UnknownKeyword);
	}

	static toResponsesTypeNode(responses: ResponsesObject): TypeNode {
		return t.createTypeLiteralNode(
			Object.entries(responses).map(([code, mediaTypes]) => {
				const schema = mediaTypes[0]?.schema;
				return t.createPropertySignature(
					undefined,
					t.createStringLiteral(code),
					undefined,
					schema
						? Generator.toTypeNode(schema)
						: t.createToken(SyntaxKind.UnknownKeyword)
				);
			})
		);
	}

	static deduplicateTypes(types: TypeNode[]): TypeNode[] {
		const seen = new Set<string>();
		const unique: TypeNode[] = [];
		for (const type of types) {
			const key = Generator.getTypeNodeKey(type);
			if (!seen.has(key)) {
				seen.add(key);
				unique.push(type);
			}
		}
		return unique;
	}

	static getTypeNodeKey(type: TypeNode): string {
		return JSON.stringify(type);
	}

	static toDeclarationNodes(
		parameters: ParameterObject[]
	): ParameterDeclaration[] {
		const objectElements: BindingElement[] = [];
		const typeObjectElements: PropertySignature[] = [];
		const refParameters: ParameterDeclaration[] = [];

		for (const parameter of parameters) {
			if (parameter.ref) {
				// Handle reference parameters as standalone parameters
				const refName = Base.ref2name(parameter.ref);
				refParameters.push(
					t.createParameterDeclaration(
						undefined,
						undefined,
						t.createIdentifier(Base.toIdentifier(refName)),
						undefined,
						t.createTypeReferenceNode(
							t.createIdentifier(Base.upperCamelCase(Base.normalize(refName)))
						),
						undefined
					)
				);
			} else {
				const { name, schema, required } = parameter;
				const key = Base.camelCase(Base.normalize(name));
				const id = Base.toIdentifier(name);
				objectElements.push(
					t.createBindingElement(
						undefined,
						key === id ? undefined : t.createIdentifier(key),
						t.createIdentifier(id)
					)
				);

				typeObjectElements.push(
					t.createPropertySignature(
						[],
						t.createIdentifier(key),
						required ? undefined : t.createToken(SyntaxKind.QuestionToken),
						!schema
							? t.createToken(SyntaxKind.UnknownKeyword)
							: Generator.toTypeNode(schema)
					)
				);
			}
		}

		// Build object destructuring parameter for non-ref parameters
		if (objectElements.length > 0) {
			const objectParam = t.createParameterDeclaration(
				undefined,
				undefined,
				t.createObjectBindingPattern(objectElements),
				undefined,
				t.createTypeLiteralNode(typeObjectElements),
				undefined
			);
			return [objectParam, ...refParameters];
		}

		return refParameters;
	}

	/** Property keys listed in a parent schema's `required` array. */
	private static requiredPropertyKeys(schema?: SchemaObject): string[] {
		return schema && Array.isArray(schema.required) ? schema.required : [];
	}

	static toFormDataStatement(
		parameters: ParameterObject[],
		requestBody?: SchemaObject
	): Statement[] {
		const statements: Statement[] = [];
		const requiredKeys = Generator.requiredPropertyKeys(requestBody);
		const fdDeclaration = t.createVariableStatement(
			undefined,
			t.createVariableDeclarationList(
				[
					t.createVariableDeclaration(
						t.createIdentifier('fd'),
						undefined,
						undefined,
						t.createNewExpression(t.createIdentifier('FormData'), undefined, [])
					),
				],
				NodeFlags.Const
			)
		);

		statements.push(fdDeclaration);

		parameters.forEach((parameter) => {
			const id = t.createIdentifier(Base.toIdentifier(parameter.name));
			statements.push(
				t.createExpressionStatement(
					t.createBinaryExpression(
						id,
						t.createToken(SyntaxKind.AmpersandAmpersandToken),
						t.createCallExpression(
							t.createPropertyAccessExpression(
								t.createIdentifier('fd'),
								t.createIdentifier('append')
							),
							undefined,
							[t.createStringLiteral(parameter.name), id]
						)
					)
				)
			);
		});

		if (
			requestBody &&
			requestBody.type === 'object' &&
			requestBody.properties &&
			Object.keys(requestBody.properties).length !== 0
		) {
			Object.keys(requestBody.properties).forEach((key) => {
				const schemaByKey = requestBody.properties![key];
				const accessor = t.createElementAccessExpression(
					t.createIdentifier('req'),
					t.createStringLiteral(key)
				);
				if (
					schemaByKey.type === ArraySchemaType.array &&
					Generator.isBinarySchema(schemaByKey)
				) {
					const loop = t.createForOfStatement(
						undefined,
						t.createVariableDeclarationList(
							[t.createVariableDeclaration('file')],
							NodeFlags.Const
						),
						accessor,
						t.createBlock([
							t.createExpressionStatement(
								t.createCallExpression(
									t.createPropertyAccessExpression(
										t.createIdentifier('fd'),
										t.createIdentifier('append')
									),
									[],
									[
										t.createStringLiteral(key),
										t.createIdentifier('file'),
										t.createPropertyAccessExpression(
											t.createAsExpression(
												t.createIdentifier('file'),
												t.createTypeReferenceNode(
													t.createIdentifier('File'),
													undefined
												)
											),
											t.createIdentifier('name')
										),
									]
								)
							),
						])
					);
					statements.push(
						requiredKeys.includes(key)
							? loop
							: t.createIfStatement(
									t.createBinaryExpression(
										accessor,
										t.createToken(SyntaxKind.ExclamationEqualsToken),
										t.createToken(SyntaxKind.NullKeyword)
									),
									t.createBlock([loop], true)
								)
					);
				} else {
					if (requiredKeys.includes(key)) {
						statements.push(
							t.createExpressionStatement(
								t.createCallExpression(
									t.createPropertyAccessExpression(
										t.createIdentifier('fd'),
										t.createIdentifier('append')
									),
									undefined,
									[
										t.createStringLiteral(key),
										schemaByKey.type === 'string' ||
										Generator.isBinarySchema(schemaByKey as SchemaObject) ||
										(schemaByKey as SingleTypeSchemaObject).isRef
											? t.createElementAccessExpression(
													t.createIdentifier('req'),
													t.createStringLiteral(key)
												)
											: schemaByKey.type === 'array' ||
													schemaByKey.type === 'object'
												? t.createCallExpression(
														t.createPropertyAccessExpression(
															t.createIdentifier('JSON'),
															t.createIdentifier('stringify')
														),
														undefined,
														[
															t.createElementAccessExpression(
																t.createIdentifier('req'),
																t.createStringLiteral(key)
															),
														]
													)
												: t.createCallExpression(
														t.createIdentifier('String'),
														undefined,
														[
															t.createElementAccessExpression(
																t.createIdentifier('req'),
																t.createStringLiteral(key)
															),
														]
													),
									]
								)
							)
						);
					} else {
						statements.push(
							t.createExpressionStatement(
								t.createBinaryExpression(
									t.createElementAccessExpression(
										t.createIdentifier('req'),
										t.createStringLiteral(key)
									),
									t.createToken(SyntaxKind.AmpersandAmpersandToken),
									t.createCallExpression(
										t.createPropertyAccessExpression(
											t.createIdentifier('fd'),
											t.createIdentifier('append')
										),
										undefined,
										[
											t.createStringLiteral(key),
											schemaByKey.type === 'string' ||
											Generator.isBinarySchema(schemaByKey as SchemaObject) ||
											(schemaByKey as SingleTypeSchemaObject).isRef
												? t.createElementAccessExpression(
														t.createIdentifier('req'),
														t.createStringLiteral(key)
													)
												: schemaByKey.type === 'array' ||
														schemaByKey.type === 'object'
													? t.createCallExpression(
															t.createPropertyAccessExpression(
																t.createIdentifier('JSON'),
																t.createIdentifier('stringify')
															),
															undefined,
															[
																t.createElementAccessExpression(
																	t.createIdentifier('req'),
																	t.createStringLiteral(key)
																),
															]
														)
													: t.createCallExpression(
															t.createIdentifier('String'),
															undefined,
															[
																t.createElementAccessExpression(
																	t.createIdentifier('req'),
																	t.createStringLiteral(key)
																),
															]
														),
										]
									)
								)
							)
						);
					}
				}
			});
		}

		return statements;
	}

	/**
	 * Build statements that construct a `URLSearchParams` from request body
	 * fields for an `application/x-www-form-urlencoded` request.
	 *
	 * Skips `undefined` / `null` values so optional fields don't end up as
	 * the literal string `"undefined"` in the URL (fixes #8).
	 *
	 * The resulting `sp` variable is referenced by the adapter as the
	 * `body` payload.
	 */
	static toURLSearchParamsStatement(
		parameters: ParameterObject[],
		requestBody?: SchemaObject
	): Statement[] {
		const statements: Statement[] = [];
		const spDeclaration = t.createVariableStatement(
			undefined,
			t.createVariableDeclarationList(
				[
					t.createVariableDeclaration(
						t.createIdentifier('sp'),
						undefined,
						undefined,
						t.createNewExpression(
							t.createIdentifier('URLSearchParams'),
							undefined,
							[]
						)
					),
				],
				NodeFlags.Const
			)
		);
		statements.push(spDeclaration);

		const appendValue = (
			key: string,
			valueExpr: import('typescript').Expression
		): Statement =>
			t.createExpressionStatement(
				t.createCallExpression(
					t.createPropertyAccessExpression(
						t.createIdentifier('sp'),
						t.createIdentifier('append')
					),
					undefined,
					[t.createStringLiteral(key), valueExpr]
				)
			);

		// Body-level fields.
		if (
			requestBody &&
			requestBody.type === 'object' &&
			requestBody.properties &&
			Object.keys(requestBody.properties).length !== 0
		) {
			const requiredKeys = Generator.requiredPropertyKeys(requestBody);
			for (const key of Object.keys(requestBody.properties)) {
				const fieldSchema = requestBody.properties[key];
				const required = requiredKeys.includes(key);
				const accessor = t.createElementAccessExpression(
					t.createIdentifier('req'),
					t.createStringLiteral(key)
				);
				const nonNull = t.createBinaryExpression(
					accessor,
					t.createToken(SyntaxKind.ExclamationEqualsToken),
					t.createToken(SyntaxKind.NullKeyword)
				);

				if (fieldSchema.type === ArraySchemaType.array) {
					// OpenAPI form encoding explodes arrays into repeated keys.
					const item = t.createIdentifier('item');
					const loop = t.createForOfStatement(
						undefined,
						t.createVariableDeclarationList(
							[t.createVariableDeclaration(item)],
							NodeFlags.Const
						),
						accessor,
						t.createBlock(
							[
								appendValue(
									key,
									Generator.toFormDataCompatibleString(
										item,
										(fieldSchema as ArrayTypeSchemaObject).items
									)
								),
							],
							true
						)
					);
					statements.push(
						required
							? loop
							: t.createIfStatement(nonNull, t.createBlock([loop], true))
					);
					continue;
				}

				const append = appendValue(
					key,
					Generator.toFormDataCompatibleString(accessor, fieldSchema)
				);
				statements.push(
					required
						? append
						: t.createIfStatement(nonNull, t.createBlock([append], true))
				);
			}
		}

		// Standalone query-style parameters (rare for form bodies, but kept
		// for symmetry with `toFormDataStatement`).
		for (const parameter of parameters) {
			if (
				parameter.in === ParameterIn.header ||
				parameter.in === ParameterIn.cookie ||
				parameter.in === ParameterIn.path
			) {
				continue;
			}
			const accessor = t.createIdentifier(Base.toIdentifier(parameter.name));
			statements.push(
				t.createIfStatement(
					t.createBinaryExpression(
						accessor,
						t.createToken(SyntaxKind.ExclamationEqualsToken),
						t.createToken(SyntaxKind.NullKeyword)
					),
					t.createBlock(
						[
							appendValue(
								parameter.name,
								Generator.toFormDataCompatibleString(accessor)
							),
						],
						true
					)
				)
			);
		}

		return statements;
	}

	/**
	 * Render `expr` as a string suitable for `FormData.append` /
	 * `URLSearchParams.append`. Object/array schemas are JSON-stringified,
	 * everything else is coerced via `String(...)`.
	 */
	private static toFormDataCompatibleString(
		expr: import('typescript').Expression,
		schema?: SchemaObject
	): import('typescript').Expression {
		if (schema && (schema.type === 'object' || schema.type === 'array')) {
			return t.createCallExpression(
				t.createPropertyAccessExpression(
					t.createIdentifier('JSON'),
					t.createIdentifier('stringify')
				),
				undefined,
				[expr]
			);
		}
		return t.createCallExpression(t.createIdentifier('String'), undefined, [
			expr,
		]);
	}

	static bodyBlock(
		uri: string,
		method: string,
		parameters: ParameterObject[],
		requestBody: MediaTypeObject | undefined,
		response: MediaTypeObject | undefined,
		adapter: Adapter,
		errorMode?: ErrorMode,
		auth?: AuthArgument,
		requestControl?: RequestControl
	): Block {
		const shouldParseResponseToJSON = 'application/json' === response?.type;

		// Parameters that look like form fields (Swagger 2.0 style) or are
		// binary (3.x style, often co-located with multipart/form-data).
		const parametersShouldPutInFormData = parameters.filter(
			(p) =>
				p.in === ParameterIn.formData ||
				(p.schema && Generator.isBinarySchema(p.schema))
		);

		const parametersShouldNotPutInFormData = parameters.filter(
			(p) => !parametersShouldPutInFormData.includes(p)
		);

		// Parameters that look like Swagger 2.0 body params (rare in 3.x, but
		// kept for backwards compatibility with V2 specs).
		const inBody = parametersShouldNotPutInFormData.filter(
			(p) => !p.in || p.in === 'body'
		);

		const isRequestBodyContainsBinary =
			requestBody?.schema &&
			'properties' in requestBody.schema &&
			Object.values(requestBody.schema?.properties ?? {}).some((p) =>
				Generator.isBinarySchema(p)
			);

		const hasBinaryInParameters = parameters.some(
			(p) => p?.schema && Generator.isBinarySchema(p.schema)
		);

		// --- Decide body kind -------------------------------------------------
		const mediaType = (requestBody?.type ?? '')
			.toLowerCase()
			.split(';')[0]
			?.trim();

		const requestSchemaIsBinary =
			requestBody?.schema && Generator.isBinarySchema(requestBody.schema);

		// A multipart body made only of text parts (no binary, no nested
		// objects/refs) still needs FormData; otherwise it would send nothing.
		const multipartParts =
			requestBody?.schema &&
			'properties' in requestBody.schema &&
			requestBody.schema.properties
				? Object.values(requestBody.schema.properties)
				: [];
		const hasOnlyTextParts =
			multipartParts.length > 0 &&
			multipartParts.every((part) => Generator.isTextSchema(part));

		let bodyKind: BodyKind = 'none';
		let bodyContentType: string | undefined;

		if (mediaType === 'multipart/form-data') {
			// Multipart: binary content, form parameters, or a purely textual
			// schema all trigger FormData construction.
			if (
				hasBinaryInParameters ||
				isRequestBodyContainsBinary ||
				hasOnlyTextParts ||
				parametersShouldPutInFormData.length > 0
			) {
				bodyKind = 'form-data';
				// Don't set Content-Type — runtime needs to add the boundary.
			}
		} else if (mediaType === 'application/x-www-form-urlencoded') {
			// URLSearchParams for any form-urlencoded request.
			bodyKind = 'urlencoded';
			bodyContentType = 'application/x-www-form-urlencoded';
		} else if (mediaType === 'application/json') {
			// Only emit a JSON body if the spec actually describes one
			// (schema or inBody parameters). The default `application/json`
			// placeholder injected by `schemaToStatemets` for body-less
			// operations has no schema and no params — leave those alone.
			if (requestBody?.schema || inBody.length > 0) {
				bodyKind = 'json';
				bodyContentType = 'application/json';
			}
		} else if (requestSchemaIsBinary) {
			// Single binary request body (Blob/File) — pass it through directly.
			bodyKind = 'binary';
			bodyContentType = requestBody?.type;
		} else if (requestBody?.schema) {
			// Unknown textual type with a schema (e.g. application/xml,
			// text/plain). We don't have a built-in serializer for these —
			// fall back to JSON.stringify. The Content-Type header is set
			// from the spec so the server still routes the request correctly.
			bodyKind = 'json';
			bodyContentType = requestBody?.type;
		}
		// No schema and unknown type → fall through to `none`.

		// Pre-statements: FormData / URLSearchParams construction.
		const preStatements: Statement[] = [];
		if (bodyKind === 'form-data') {
			preStatements.push(
				...Generator.toFormDataStatement(
					parametersShouldPutInFormData,
					requestBody?.schema
				)
			);
		} else if (bodyKind === 'urlencoded') {
			preStatements.push(
				...Generator.toURLSearchParamsStatement(
					parametersShouldNotPutInFormData,
					requestBody?.schema
				)
			);
		}

		return t.createBlock([
			...preStatements,
			...adapter.client(
				uri,
				method,
				parametersShouldNotPutInFormData,
				requestBody,
				response,
				adapter,
				bodyKind,
				bodyContentType,
				shouldParseResponseToJSON,
				errorMode,
				auth,
				requestControl
			),
		]);
	}

	/**
	 * Resolves effective security requirements into concrete injections.
	 * Requirements are OR-ed by the spec; we inject every credential the
	 * caller provides, so either branch of an OR works.
	 */
	static toAuthInjections(
		security: SecurityRequirementObject[] | undefined,
		schemes: Record<string, SecuritySchemeObject>
	): AuthInjection[] {
		const injections: AuthInjection[] = [];
		const seen = new Set<string>();

		for (const requirement of security ?? []) {
			for (const schemeName of Object.keys(requirement)) {
				const scheme = schemes[schemeName];
				if (!scheme) continue;

				let injection: AuthInjection | undefined;
				if (scheme.type === 'apiKey' && scheme.in && scheme.name) {
					injection = {
						scheme: schemeName,
						location: scheme.in,
						name: scheme.name,
						kind: 'raw',
					};
				} else if (scheme.type === 'http') {
					injection = {
						scheme: schemeName,
						location: 'header',
						name: 'Authorization',
						kind: scheme.scheme === 'basic' ? 'basic' : 'bearer',
					};
				} else if (
					scheme.type === 'basic' ||
					scheme.type === 'oauth2' ||
					scheme.type === 'openIdConnect'
				) {
					injection = {
						scheme: schemeName,
						location: 'header',
						name: 'Authorization',
						kind: scheme.type === 'basic' ? 'basic' : 'bearer',
					};
				}
				if (!injection) continue;

				const key = `${injection.location}:${injection.name}`;
				if (seen.has(key)) continue;
				seen.add(key);
				injections.push(injection);
			}
		}

		return injections;
	}

	/** `{ [scheme: string]: string | { username: string; password: string } }` */
	private static authOptionsTypeNode(): TypeNode {
		return t.createTypeLiteralNode([
			t.createIndexSignature(
				undefined,
				[
					t.createParameterDeclaration(
						undefined,
						undefined,
						t.createIdentifier('scheme'),
						undefined,
						t.createKeywordTypeNode(SyntaxKind.StringKeyword)
					),
				],
				t.createUnionTypeNode([
					t.createKeywordTypeNode(SyntaxKind.StringKeyword),
					t.createTypeLiteralNode([
						t.createPropertySignature(
							undefined,
							t.createIdentifier('username'),
							undefined,
							t.createKeywordTypeNode(SyntaxKind.StringKeyword)
						),
						t.createPropertySignature(
							undefined,
							t.createIdentifier('password'),
							undefined,
							t.createKeywordTypeNode(SyntaxKind.StringKeyword)
						),
					]),
				])
			),
		]);
	}

	/** `{ signal?: AbortSignal; headers?: Record<string, string>; timeout?: number }` */
	private static requestOptionsTypeNode(): TypeNode {
		const stringType = t.createKeywordTypeNode(SyntaxKind.StringKeyword);
		return t.createTypeLiteralNode([
			t.createPropertySignature(
				undefined,
				t.createIdentifier('signal'),
				t.createToken(SyntaxKind.QuestionToken),
				t.createTypeReferenceNode(t.createIdentifier('AbortSignal'))
			),
			t.createPropertySignature(
				undefined,
				t.createIdentifier('headers'),
				t.createToken(SyntaxKind.QuestionToken),
				t.createTypeReferenceNode(t.createIdentifier('Record'), [
					stringType,
					stringType,
				])
			),
			t.createPropertySignature(
				undefined,
				t.createIdentifier('timeout'),
				t.createToken(SyntaxKind.QuestionToken),
				t.createKeywordTypeNode(SyntaxKind.NumberKeyword)
			),
		]);
	}

	static schemaToStatemets(
		parsedDoc: ProviderInitResult,
		adaptor: Adapter,
		options: Omit<ProviderInitOptions, 'docURL' | 'output' | 'requestOptions'>
	): Statement[] {
		const statements = [] as Statement[];
		const { apis, schemas = {}, enums, securitySchemes = {} } = parsedDoc;

		const enumNames: string[] = [];

		for (const enumObject of enums) {
			enumNames.push(Base.upperCamelCase(enumObject.name));
			const usedKeys = new Set<string>();
			const members = enumObject.enum
				.filter(
					(member): member is string | number =>
						typeof member === 'string' || typeof member === 'number'
				)
				.map((member, index) => {
					let key =
						typeof member === 'string' &&
						!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(member)
							? member
							: `Value_${String(member).replace(/[^A-Za-z0-9]/g, '_')}`;
					// `+1` and `-1` both normalize to `Value__1`; keep keys unique.
					if (usedKeys.has(key)) key = `${key}_${index}`;
					usedKeys.add(key);
					return t.createEnumMember(
						t.createStringLiteral(key),
						typeof member === 'string'
							? t.createStringLiteral(member)
							: t.createNumericLiteral(member)
					);
				});
			statements.push(
				t.createEnumDeclaration(
					[t.createToken(SyntaxKind.ExportKeyword)],
					t.createIdentifier(Base.upperCamelCase(enumObject.name)),
					members
				)
			);
		}

		for (const schemaKey in schemas) {
			if (
				Object.hasOwn(schemas, schemaKey) &&
				!enumNames.includes(Base.upperCamelCase(schemaKey))
			) {
				const schema = schemas[schemaKey];
				statements.push(
					t.createTypeAliasDeclaration(
						[t.createModifier(SyntaxKind.ExportKeyword)],
						t.createIdentifier(Base.upperCamelCase(schemaKey)),
						undefined,
						Generator.toTypeNode(schema)
					)
				);
			}
		}

		// Per-generation unique-name resolver. Lives only for this pass so
		// repeated runs / dry-runs don't leak state across generations.
		const reserveUnique = createUniqueNameResolver();
		let authTypeName: string | undefined;
		let requestOptionsTypeName: string | undefined;

		for (const uri in apis) {
			const operations = apis[uri];
			for (const operation of operations) {
				const {
					method,
					operationId,
					requestBody = [],
					responses = [],
					summary,
					deprecated,
					description,
				} = operation;

				const { parameters = [] } = operation;
				const authInjections = Generator.toAuthInjections(
					operation.security,
					securitySchemes
				);
				let authArgument: AuthArgument | undefined;
				let authTypeReference: TypeReferenceNode | undefined;

				if (authInjections.length > 0) {
					const typeName =
						authTypeName ??
						(() => {
							let candidate = 'AuthOptions';
							while (
								Object.keys(schemas).some(
									(key) => Base.upperCamelCase(key) === candidate
								) ||
								enumNames.includes(candidate)
							) {
								candidate += '2';
							}
							return candidate;
						})();
					if (!authTypeName) {
						authTypeName = typeName;
						statements.push(
							t.createTypeAliasDeclaration(
								[t.createModifier(SyntaxKind.ExportKeyword)],
								t.createIdentifier(typeName),
								undefined,
								Generator.authOptionsTypeNode()
							)
						);
					}

					const taken = new Set(
						parameters.map((p) => Base.toIdentifier(p.name))
					);
					taken.add('req');
					let name = 'auth';
					let suffix = 2;
					while (taken.has(name)) {
						name = `auth${suffix}`;
						suffix++;
					}

					authArgument = { name, injections: authInjections };
					authTypeReference = t.createTypeReferenceNode(
						t.createIdentifier(typeName)
					);
				}

				const optionsTypeName =
					requestOptionsTypeName ??
					(() => {
						let candidate = 'RequestOptions';
						while (
							Object.keys(schemas).some(
								(key) => Base.upperCamelCase(key) === candidate
							) ||
							enumNames.includes(candidate)
						) {
							candidate += '2';
						}
						return candidate;
					})();
				if (!requestOptionsTypeName) {
					requestOptionsTypeName = optionsTypeName;
					statements.push(
						t.createTypeAliasDeclaration(
							[t.createModifier(SyntaxKind.ExportKeyword)],
							t.createIdentifier(optionsTypeName),
							undefined,
							Generator.requestOptionsTypeNode()
						)
					);
				}

				const taken = new Set(parameters.map((p) => Base.toIdentifier(p.name)));
				taken.add('req');
				if (authArgument) taken.add(authArgument.name);
				let requestControlName = 'options';
				let requestControlSuffix = 2;
				while (taken.has(requestControlName)) {
					requestControlName = `options${requestControlSuffix}`;
					requestControlSuffix++;
				}
				const requestControl: RequestControl = { name: requestControlName };

				// Add a default request, with no schema.
				if (requestBody.length === 0) {
					requestBody.push({ type: MediaTypes.JSON });
				}
				const { responseTypes } = operation;
				const responseCodes = Object.keys(responseTypes ?? {});
				if (
					responseTypes &&
					(responseCodes.length > 1 || !/^2\d\d$/.test(responseCodes[0] ?? ''))
				) {
					const responsesName = reserveUnique(
						`${Base.pathToFnName(uri, method, operationId)}Responses`
					);
					statements.push(
						t.createTypeAliasDeclaration(
							[t.createModifier(SyntaxKind.ExportKeyword)],
							t.createIdentifier(responsesName),
							undefined,
							Generator.toResponsesTypeNode(responseTypes)
						)
					);
				}

				const shouldAddExtraMethodNameSuffix = requestBody.length > 1;

				for (const req of requestBody) {
					const statement = t.createFunctionDeclaration(
						[
							t.createModifier(SyntaxKind.ExportKeyword),
							t.createModifier(SyntaxKind.AsyncKeyword),
						],
						undefined,
						reserveUnique(
							Base.pathToFnName(uri, method, operationId) +
								(shouldAddExtraMethodNameSuffix
									? Base.mediaTypeToSuffix(req.type)
									: '')
						),
						undefined,
						[
							...(parameters.length > 0
								? Generator.toDeclarationNodes(parameters)
								: []),
							...(req?.schema
								? [Generator.toRequestBodyTypeNode(req.schema)]
								: []),
							...(authArgument && authTypeReference
								? [
										t.createParameterDeclaration(
											undefined,
											undefined,
											t.createIdentifier(authArgument.name),
											t.createToken(SyntaxKind.QuestionToken),
											authTypeReference
										),
									]
								: []),
							t.createParameterDeclaration(
								undefined,
								undefined,
								t.createIdentifier(requestControl.name),
								t.createToken(SyntaxKind.QuestionToken),
								t.createTypeReferenceNode(t.createIdentifier(optionsTypeName))
							),
						].filter(Boolean) as ParameterDeclaration[],
						undefined,
						Generator.bodyBlock(
							options.baseURL + uri,
							method,
							parameters,
							req,
							responses[0],
							adaptor,
							options.errorMode,
							authArgument,
							requestControl
						)
					);

					const mergedDescription = [description, summary]
						.filter(Boolean)
						.map((part) => part?.trim())
						.join('. ');
					Generator.addComments(
						statement,
						[
							mergedDescription && {
								comment: mergedDescription,
							},
							deprecated && {
								tag: 'deprecated',
							},
							...Generator.generateParamTags(parameters, req),
							...(authArgument
								? [
										{
											tag: 'param',
											paramName: authArgument.name,
											type: 'AuthOptions',
											comment:
												'Optional security credentials, keyed by scheme name',
										},
									]
								: []),
							{
								tag: 'param',
								paramName: requestControl.name,
								type: optionsTypeName,
								comment: 'Optional abort signal, extra headers and timeout',
							},
						].filter(Boolean) as CommentObject[]
					);
					statements.push(statement);
				}
			}
		}

		return statements;
	}

	static async prettier(code: string) {
		return await format(code, {
			parser: 'typescript',
		});
	}

	/**
	 * Splits generated code into `types.ts`, one file per tag, and `index.ts`.
	 * Shared type declarations live in `types.ts`; tag files import them and
	 * export only their functions.
	 */
	static async genCodeMulti(
		schema: ProviderInitResult,
		initOptions: ProviderInitOptions,
		adaptor: Adapter
	): Promise<{ code: string; files: Record<string, string> }> {
		const genOptions = {
			baseURL: initOptions.baseURL ?? '',
			errorMode:
				initOptions.errorMode === 'throw' || initOptions.errorMode === 'result'
					? initOptions.errorMode
					: undefined,
		};

		const isTypeDeclaration = (statement: Statement) =>
			isEnumDeclaration(statement) ||
			isTypeAliasDeclaration(statement) ||
			isInterfaceDeclaration(statement);

		const allStatements = Generator.schemaToStatemets(
			schema,
			adaptor,
			genOptions
		);
		const typeStatements = allStatements.filter(isTypeDeclaration);
		const typeNames = typeStatements
			.map((statement) =>
				isEnumDeclaration(statement) ||
				isTypeAliasDeclaration(statement) ||
				isInterfaceDeclaration(statement)
					? statement.name.text
					: undefined
			)
			.filter((name): name is string => Boolean(name));

		const groups = new Map<string, PathsObject>();
		for (const [uri, operations] of Object.entries(schema.apis)) {
			for (const operation of operations) {
				const tag = operation.tags?.[0] ?? 'default';
				const apis = groups.get(tag) ?? {};
				apis[uri] ??= [];
				apis[uri].push(operation);
				groups.set(tag, apis);
			}
		}

		const files: Record<string, string> = {};
		const used = new Set(['index', 'types']);
		files['types.ts'] = await Generator.prettier(
			Generator.toCode(typeStatements)
		);

		const exportLines = ["export * from './types.js';"];
		for (const [tag, apis] of groups) {
			const tagStatements = Generator.schemaToStatemets(
				{ ...schema, apis },
				adaptor,
				genOptions
			).filter((statement) => !isTypeDeclaration(statement));

			const nodes: Statement[] = [];
			if (typeNames.length > 0) {
				nodes.push(
					t.createImportDeclaration(
						undefined,
						t.createImportClause(
							true,
							undefined,
							t.createNamedImports(
								typeNames.map((name) =>
									t.createImportSpecifier(
										false,
										undefined,
										t.createIdentifier(name)
									)
								)
							)
						),
						t.createStringLiteral('./types.js')
					)
				);
			}
			nodes.push(...tagStatements);

			let code = Generator.toCode(nodes);
			if (initOptions.importClientSource) {
				code = initOptions.importClientSource + '\n\n' + code;
			}

			const fileName = Generator.uniqueFileName(tag, used);
			files[`${fileName}.ts`] = await Generator.prettier(code);
			exportLines.push(`export * from './${fileName}.js';`);
		}

		const index = await Generator.prettier(exportLines.join('\n'));
		files['index.ts'] = index;
		return { code: index, files };
	}

	/** Lower-case file stem that cannot collide with reserved or earlier names. */
	private static uniqueFileName(tag: string, used: Set<string>): string {
		const base =
			tag
				.trim()
				.toLowerCase()
				.replace(/[^a-z0-9]+/g, '-')
				.replace(/^-+|-+$/g, '') || 'default';
		let name = base;
		let suffix = 2;
		while (used.has(name)) {
			name = `${base}-${suffix}`;
			suffix++;
		}
		used.add(name);
		return name;
	}

	static async genCode(
		schema: ProviderInitResult,
		initOptions: ProviderInitOptions,
		adaptor: Adapter
	) {
		const { importClientSource, errorMode } = initOptions;
		const statements = Generator.schemaToStatemets(schema, adaptor, {
			baseURL: initOptions.baseURL ?? '',
			// Config files are untyped; ignore unknown modes.
			errorMode:
				errorMode === 'throw' || errorMode === 'result' ? errorMode : undefined,
		});
		let code = Generator.toCode(statements);

		if (importClientSource) {
			code = importClientSource + '\n\n' + code;
		}

		return await Generator.prettier(code);
	}
}
