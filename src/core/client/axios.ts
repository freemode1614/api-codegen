/* eslint-disable unicorn/prefer-spread */
/**
 * File containing the implementation of the AxiosAdapter class.
 * This adapter is responsible for generating code that uses the Axios HTTP client library.
 */

import type {
	Expression,
	ObjectLiteralElementLike,
	PropertyAssignment,
	Statement,
	TypeReferenceNode,
} from 'typescript';
import { NodeFlags, SyntaxKind, factory as t } from 'typescript';
import {
	Adapter,
	type AuthArgument,
	authHeaderEntries,
	type BodyKind,
	cookieHeaderExpression,
	optionalAccess,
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
 * Adapter class implementing support for generating code that makes use of the Axios HTTP client library.
 * This adapter defines custom behavior and field mappings specific to the Axios client.
 */
export class AxiosAdapter extends Adapter {
	/**
	 * Name of the field used to specify the HTTP method in the request configuration.
	 */
	readonly methodFieldName = 'method';

	/**
	 * Name of the field used to specify the request body (data) in the request configuration.
	 */
	readonly bodyFieldName = 'data';

	/**
	 * Name of the field used to specify the request headers in the request configuration.
	 */
	readonly headersFieldName = 'headers';

	/**
	 * Name of the field used to specify the query parameters in the request configuration.
	 */
	readonly queryFieldName = 'params';

	/**
	 * The name of the client this adapter is configured for, which is 'axios' in this case.
	 */
	readonly name = 'axios';

	/**
	 * Method that should generate and return the client-specific configuration statements.
	 *
	 * @returns {Statement[]} An array of TypeScript statements that define the client configuration.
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
		_shouldUseJSONResponse: boolean,
		errorMode?: ErrorMode,
		auth?: AuthArgument,
		requestControl?: RequestControl
	): Statement[] {
		const statements: Statement[] = [];

		// Split parameters into header and body parameters
		const inBody = parameters.filter((p) => !p.in || p.in === 'body');
		const inHeader = parameters.filter((p) => p.in === 'header');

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
						optionalAccess(requestControl, 'signal')
					),
					t.createPropertyAssignment(
						t.createIdentifier('timeout'),
						optionalAccess(requestControl, 'timeout')
					)
				);
			}

			let bodyExpr: Expression | undefined;
			switch (bodyKind) {
				case 'form-data':
					bodyExpr = t.createIdentifier('fd');
					break;
				case 'urlencoded':
					bodyExpr = t.createIdentifier('sp');
					break;
				case 'json':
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

		// Construct the axios call and return statement
		const axiosCall = t.createCallExpression(
			t.createIdentifier(adapter.name),
			response?.schema
				? [
						Generator.toTypeNode(
							response.schema
						) as unknown as TypeReferenceNode,
					]
				: // No schema declared — type the response as `unknown`
					// so the function signature stays explicit.
					[
						t.createTypeReferenceNode(
							t.createIdentifier('unknown')
						) as unknown as TypeReferenceNode,
					],
			[Generator.toUrlTemplate(uri, parameters, '', auth), toLiterlExpression()]
		);

		// Axios rejects on non-2xx by default, so `throw` needs no extra code.
		if (errorMode !== 'result') {
			statements.push(t.createReturnStatement(axiosCall));
			return statements;
		}

		const prop = (name: string, value: Expression) =>
			t.createPropertyAssignment(t.createIdentifier(name), value);
		const resProp = (name: string) =>
			t.createPropertyAccessExpression(
				t.createIdentifier('res'),
				t.createIdentifier(name)
			);
		const errorProp = (name: string) =>
			t.createPropertyAccessExpression(
				t.createPropertyAccessExpression(
					t.createIdentifier('failure'),
					t.createIdentifier('response')
				),
				t.createIdentifier(name)
			);
		const result = (ok: boolean, key: string, value: Expression) =>
			t.createObjectLiteralExpression(
				[
					prop(
						'ok',
						t.createAsExpression(
							ok ? t.createTrue() : t.createFalse(),
							t.createTypeReferenceNode(t.createIdentifier('const'))
						)
					),
					prop('status', ok ? resProp('status') : errorProp('status')),
					prop(key, value),
				],
				true
			);

		statements.push(
			t.createTryStatement(
				t.createBlock(
					[
						t.createVariableStatement(
							undefined,
							t.createVariableDeclarationList(
								[
									t.createVariableDeclaration(
										t.createIdentifier('res'),
										undefined,
										undefined,
										t.createAwaitExpression(axiosCall)
									),
								],
								NodeFlags.Const
							)
						),
						t.createReturnStatement(result(true, 'data', resProp('data'))),
					],
					true
				),
				t.createCatchClause(
					t.createVariableDeclaration(t.createIdentifier('err')),
					t.createBlock(
						[
							t.createVariableStatement(
								undefined,
								t.createVariableDeclarationList(
									[
										t.createVariableDeclaration(
											t.createIdentifier('failure'),
											undefined,
											undefined,
											t.createAsExpression(
												t.createIdentifier('err'),
												t.createTypeLiteralNode([
													t.createPropertySignature(
														undefined,
														t.createIdentifier('response'),
														t.createToken(SyntaxKind.QuestionToken),
														t.createTypeLiteralNode([
															t.createPropertySignature(
																undefined,
																t.createIdentifier('status'),
																undefined,
																t.createKeywordTypeNode(
																	SyntaxKind.NumberKeyword
																)
															),
															t.createPropertySignature(
																undefined,
																t.createIdentifier('data'),
																undefined,
																t.createKeywordTypeNode(
																	SyntaxKind.UnknownKeyword
																)
															),
														])
													),
												])
											)
										),
									],
									NodeFlags.Const
								)
							),
							t.createIfStatement(
								t.createPropertyAccessExpression(
									t.createIdentifier('failure'),
									t.createIdentifier('response')
								),
								t.createBlock(
									[
										t.createReturnStatement(
											result(false, 'error', errorProp('data'))
										),
									],
									true
								)
							),
							t.createThrowStatement(t.createIdentifier('err')),
						],
						true
					)
				),
				undefined
			)
		);

		return statements;
	}
}
