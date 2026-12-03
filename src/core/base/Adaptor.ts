/**
 * @file Adapter abstract class definition
 * @author wp.l
 * @description Base adapter implementation for various code generation tools
 */

import type { Expression, Statement } from 'typescript';
import { SyntaxKind, factory as t } from 'typescript';
import type {
	ErrorMode,
	MediaTypeObject,
	ParameterObject,
} from '../interface.js';
import { Base } from './Base.js';

/**
 * Builds a `Cookie` header value from OpenAPI cookie parameters.
 * Undefined/null values are filtered out at runtime.
 */
export function cookieHeaderExpression(
	parameters: ParameterObject[]
): Expression {
	const entries = parameters
		.filter((p) => p.in === 'cookie')
		.map((parameter) => {
			const id = t.createIdentifier(
				Base.camelCase(Base.normalize(parameter.name))
			);
			return t.createConditionalExpression(
				t.createBinaryExpression(
					id,
					t.createToken(SyntaxKind.ExclamationEqualsToken),
					t.createToken(SyntaxKind.NullKeyword)
				),
				t.createToken(SyntaxKind.QuestionToken),
				t.createTemplateExpression(t.createTemplateHead(`${parameter.name}=`), [
					t.createTemplateSpan(
						t.createCallExpression(
							t.createIdentifier('encodeURIComponent'),
							undefined,
							[
								t.createCallExpression(
									t.createIdentifier('String'),
									undefined,
									[id]
								),
							]
						),
						t.createTemplateTail('')
					),
				]),
				t.createToken(SyntaxKind.ColonToken),
				t.createStringLiteral('')
			);
		});

	return t.createCallExpression(
		t.createPropertyAccessExpression(
			t.createCallExpression(
				t.createPropertyAccessExpression(
					t.createArrayLiteralExpression(entries, true),
					t.createIdentifier('filter')
				),
				undefined,
				[t.createIdentifier('Boolean')]
			),
			t.createIdentifier('join')
		),
		undefined,
		[t.createStringLiteral('; ')]
	);
}

/**
 * Body shape used to encode the request payload.
 *
 * - `json`         — `application/json` (or unknown textual type): serialise via `JSON.stringify`.
 * - `form-data`    — `multipart/form-data` (or any request containing files): build `FormData`.
 * - `urlencoded`   — `application/x-www-form-urlencoded`: build `URLSearchParams`.
 * - `binary`       — single binary/blob parameter: pass the value directly.
 * - `none`         — no body.
 */
export type BodyKind = 'json' | 'form-data' | 'urlencoded' | 'binary' | 'none';

/**
 * Base adapter for tool
 * This abstract class serves as the foundation for implementing adapters for different code generation tools
 */
export abstract class Adapter {
	/**
	 * @abstract The unique name/identifier for this adapter implementation
	 */
	abstract readonly name: string;

	/**
	 * @abstract The name of the field used to specify the HTTP method in API calls
	 */
	abstract readonly methodFieldName: string;

	/**
	 * @abstract The name of the field used to specify the request body in API calls
	 */
	abstract readonly bodyFieldName: string;

	/**
	 * @abstract The name of the field used to specify request headers in API calls
	 */
	abstract readonly headersFieldName: string;

	/**
	 * @abstract The name of the field used to specify query parameters in API calls
	 */
	abstract readonly queryFieldName: string;

	/**
	 * @abstract
	 * @param {string} uri - The API endpoint URI
	 * @param {string} method - The HTTP method (e.g., GET, POST, etc.)
	 * @param {ParameterObject[]} parameters - An array of parameters for the API call
	 * @param {MediaTypeObject | undefined} requestBody - The request body payload (if applicable)
	 * @param {MediaTypeObject | undefined} response - The expected response format (if applicable)
	 * @param {Adapter} adapter - An instance of the adapter being used
	 * @param {BodyKind} bodyKind - How the request body should be encoded
	 * @param {string | undefined} bodyContentType - The Content-Type header to set (undefined means "let the runtime decide", e.g. for multipart with boundary)
	 * @param {boolean} useJSONResponse - Flag indicating whether the response should be parsed as JSON
	 * @param {ErrorMode | undefined} errorMode - Non-2xx handling (undefined keeps current behaviour)
	 * @returns {Statement[]} An array of TypeScript AST statements representing the generated code
	 */
	abstract client(
		uri: string,
		method: string,
		parameters: ParameterObject[],
		requestBody: MediaTypeObject | undefined,
		response: MediaTypeObject | undefined,
		adapter: Adapter,
		bodyKind: BodyKind,
		bodyContentType: string | undefined,
		useJSONResponse: boolean,
		errorMode?: ErrorMode
	): Statement[];
}
