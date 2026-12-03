/* eslint-disable unicorn/prefer-spread */

import type {
	Expression,
	ObjectLiteralElementLike,
	PropertyAssignment,
	Statement,
} from 'typescript';
import { SyntaxKind, factory as t } from 'typescript';
import {
	Adapter,
	type AuthArgument,
	authHeaderEntries,
	type BodyKind,
	cookieHeaderExpression,
	fetchSignalExpression,
	type RequestControl,
	withRequestHeaders,
} from '../base/Adaptor.js';
import { Base } from '../base/Base.js';
import { Generator } from '../generator/index.js';
import type {
	ErrorMode,
	MediaTypeObject,
	ParameterObject,
} from '../interface.js';

/**
 * FetchAdapter is an adapter class that generates client-side fetch requests.
 * It handles parameters, headers, and request bodies to construct proper fetch calls.
 */
export class FetchAdapter extends Adapter {
	readonly methodFieldName = 'method';
	readonly bodyFieldName = 'body';
	readonly headersFieldName = 'headers';
	readonly queryFieldName = '';
	readonly name = 'fetch';

	/**
	 * Generates client code for making API requests using the Fetch API.
	 * @param uri - The API endpoint URI
	 * @param method - The HTTP method (GET, POST, etc.)
	 * @param parameters - Array of parameters to include in the request
	 * @param requestBody - The request body media type definition
	 * @param response - The response media type definition
	 * @param adapter - The adapter instance
	 * @param bodyKind - How the body should be encoded (json / form-data / urlencoded / binary / none)
	 * @param bodyContentType - Content-Type header to inject (undefined means "let runtime decide", e.g. multipart boundary)
	 * @param shouldUseJSONResponse - Flag to use JSON parsing for the response
	 * @return - An array of generated TypeScript statements
	 */
	public client(
		uri: string,
		method: string,
		parameters: ParameterObject[],
		requestBody: MediaTypeObject | undefined,
		response: MediaTypeObject | undefined,
		adapter: Adapter,
		bodyKind: BodyKind,
		bodyContentType: string | undefined,
		shouldUseJSONResponse: boolean,
		errorMode?: ErrorMode,
		auth?: AuthArgument,
		requestControl?: RequestControl
	): Statement[] {
		const statements: Statement[] = [];

		// Split parameters into header and body parameters
		const inBody = parameters.filter((p) => !p.in || p.in === 'body');
		const inHeader = parameters.filter((p) => p.in === 'header');

		/**
		 * Creates the literal object expression for fetch options
		 * including method, headers, and body.
		 * @returns - The constructed fetch options object
		 */
		const toLiterlExpression = () => {
			const headerEntries: ObjectLiteralElementLike[] = [];
			for (const p of inHeader) {
				headerEntries.push(
					t.createPropertyAssignment(
						t.createStringLiteral(p.name),
						t.createCallExpression(
							t.createIdentifier('encodeURIComponent'),
							undefined,
							[
								t.createCallExpression(
									t.createIdentifier('String'),
									undefined,
									[t.createIdentifier(Base.camelCase(Base.normalize(p.name)))]
								),
							]
						)
					)
				);
			}
			if (bodyContentType !== undefined) {
				headerEntries.push(
					t.createPropertyAssignment(
						t.createStringLiteral('Content-Type'),
						t.createStringLiteral(bodyContentType)
					)
				);
			}
			if (
				parameters.some((p) => p.in === 'cookie') ||
				auth?.injections.some((injection) => injection.location === 'cookie')
			) {
				headerEntries.push(
					t.createPropertyAssignment(
						t.createStringLiteral('Cookie'),
						cookieHeaderExpression(parameters, auth)
					)
				);
			}
			if (auth) {
				headerEntries.push(...authHeaderEntries(auth));
			}

			const properties: PropertyAssignment[] = [
				t.createPropertyAssignment(
					t.createIdentifier(adapter.methodFieldName),
					t.createStringLiteral(method.toUpperCase())
				),
			];

			if (headerEntries.length > 0 || requestControl) {
				properties.push(
					t.createPropertyAssignment(
						t.createIdentifier(adapter.headersFieldName),
						t.createObjectLiteralExpression(
							withRequestHeaders(headerEntries, requestControl)
						)
					)
				);
			}
			if (requestControl) {
				properties.push(
					t.createPropertyAssignment(
						t.createIdentifier('signal'),
						fetchSignalExpression(requestControl)
					)
				);
			}

			let bodyExpr: import('typescript').Expression | undefined;
			switch (bodyKind) {
				case 'form-data':
					bodyExpr = t.createIdentifier('fd');
					break;
				case 'urlencoded':
					bodyExpr = t.createIdentifier('sp');
					break;
				case 'json': {
					const arg = requestBody
						? t.createIdentifier('req')
						: t.createObjectLiteralExpression(
								inBody.map((b) =>
									t.createShorthandPropertyAssignment(
										t.createIdentifier(b.name)
									)
								),
								true
							);
					bodyExpr = t.createCallExpression(
						t.createPropertyAccessExpression(
							t.createIdentifier('JSON'),
							t.createIdentifier('stringify')
						),
						[],
						[arg]
					);
					break;
				}
				case 'binary':
					bodyExpr = t.createIdentifier('req');
					break;
				case 'none':
					break;
			}

			if (bodyExpr) {
				properties.push(
					t.createPropertyAssignment(
						t.createIdentifier(adapter.bodyFieldName),
						bodyExpr
					)
				);
			}

			return t.createObjectLiteralExpression(properties, true);
		};

		// Construct the fetch call and return statement
		const fetchCall = t.createCallExpression(
			t.createIdentifier(adapter.name),
			undefined,
			[Generator.toUrlTemplate(uri, parameters, '', auth), toLiterlExpression()]
		);
		const responseProp = (name: string): Expression =>
			t.createPropertyAccessExpression(
				t.createIdentifier('response'),
				t.createIdentifier(name)
			);
		const jsonExpression = t.createAsExpression(
			t.createParenthesizedExpression(
				t.createAwaitExpression(
					t.createCallExpression(responseProp('json'), undefined, [])
				)
			),
			response?.schema
				? Generator.toTypeNode(response.schema)
				: t.createToken(SyntaxKind.UnknownKeyword)
		);
		const successExpression = shouldUseJSONResponse
			? jsonExpression
			: t.createIdentifier('response');

		// Default behaviour: return the fetch response as-is.
		if (!errorMode) {
			statements.push(
				t.createReturnStatement(
					shouldUseJSONResponse
						? t.createCallExpression(
								t.createPropertyAccessExpression(
									fetchCall,
									t.createIdentifier('then')
								),
								undefined,
								[
									t.createArrowFunction(
										[t.createModifier(SyntaxKind.AsyncKeyword)],
										[],
										[
											t.createParameterDeclaration(
												undefined,
												undefined,
												t.createIdentifier('response')
											),
										],
										undefined,
										t.createToken(SyntaxKind.EqualsGreaterThanToken),
										jsonExpression
									),
								]
							)
						: fetchCall
				)
			);
			return statements;
		}

		const notOk = t.createPrefixUnaryExpression(
			SyntaxKind.ExclamationToken,
			responseProp('ok')
		);
		const responseText = t.createAwaitExpression(
			t.createCallExpression(responseProp('text'), undefined, [])
		);
		const thenStatements: Statement[] = [];

		if (errorMode === 'throw') {
			thenStatements.push(
				t.createIfStatement(
					notOk,
					t.createBlock(
						[
							t.createThrowStatement(
								t.createCallExpression(
									t.createPropertyAccessExpression(
										t.createIdentifier('Object'),
										t.createIdentifier('assign')
									),
									undefined,
									[
										t.createNewExpression(
											t.createIdentifier('Error'),
											undefined,
											[
												t.createTemplateExpression(
													t.createTemplateHead('HTTP '),
													[
														t.createTemplateSpan(
															responseProp('status'),
															t.createTemplateTail('')
														),
													]
												),
											]
										),
										t.createObjectLiteralExpression(
											[
												t.createPropertyAssignment(
													t.createIdentifier('status'),
													responseProp('status')
												),
												t.createPropertyAssignment(
													t.createIdentifier('body'),
													responseText
												),
											],
											true
										),
									]
								)
							),
						],
						true
					)
				),
				t.createReturnStatement(successExpression)
			);
		} else {
			const result = (ok: boolean, key: string, value: Expression) =>
				t.createObjectLiteralExpression(
					[
						t.createPropertyAssignment(
							t.createIdentifier('ok'),
							t.createAsExpression(
								ok ? t.createTrue() : t.createFalse(),
								t.createTypeReferenceNode(t.createIdentifier('const'))
							)
						),
						t.createPropertyAssignment(
							t.createIdentifier('status'),
							responseProp('status')
						),
						t.createPropertyAssignment(t.createIdentifier(key), value),
					],
					true
				);

			thenStatements.push(
				t.createIfStatement(
					notOk,
					t.createBlock(
						[t.createReturnStatement(result(false, 'error', responseText))],
						true
					)
				),
				t.createReturnStatement(result(true, 'data', successExpression))
			);
		}

		statements.push(
			t.createReturnStatement(
				t.createCallExpression(
					t.createPropertyAccessExpression(
						fetchCall,
						t.createIdentifier('then')
					),
					undefined,
					[
						t.createArrowFunction(
							[t.createModifier(SyntaxKind.AsyncKeyword)],
							[],
							[
								t.createParameterDeclaration(
									undefined,
									undefined,
									t.createIdentifier('response')
								),
							],
							undefined,
							t.createToken(SyntaxKind.EqualsGreaterThanToken),
							t.createBlock(thenStatements, true)
						),
					]
				)
			)
		);

		return statements;
	}
}
