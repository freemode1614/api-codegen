/**
 * @file Adapter abstract class definition
 * @author wp.l
 * @description Base adapter implementation for various code generation tools
 */

import type {
	Expression,
	ObjectLiteralElementLike,
	Statement,
} from 'typescript';
import { SyntaxKind, factory as t } from 'typescript';
import type {
	ErrorMode,
	MediaTypeObject,
	ParameterObject,
} from '../interface.js';
import { Base } from './Base.js';

/**
 * How a security scheme is injected into a generated request.
 */
export type AuthInjection = {
	/** Key into the generated `AuthOptions` object. */
	scheme: string;
	location: 'header' | 'query' | 'cookie';
	/** Header / query / cookie name. */
	name: string;
	/** `raw` = direct value, `bearer` = `Bearer <token>`, `basic` = base64 pair. */
	kind: 'raw' | 'bearer' | 'basic';
};

/** The generated auth argument: parameter name plus its injections. */
export type AuthArgument = {
	name: string;
	injections: AuthInjection[];
};

/** The generated request-options argument (`signal`, `headers`, `timeout`). */
export type RequestControl = {
	/** Parameter name in the generated function, e.g. `options`. */
	name: string;
};

/** `options?.name` */
export function optionalAccess(
	control: RequestControl,
	name: string
): Expression {
	return t.createPropertyAccessChain(
		t.createIdentifier(control.name),
		t.createToken(SyntaxKind.QuestionDotToken),
		t.createIdentifier(name)
	);
}

/**
 * `options?.signal && options?.timeout ? AbortSignal.any([...]) : ...`,
 * combining a caller signal with a timeout when both are present.
 */
export function fetchSignalExpression(control: RequestControl): Expression {
	const signal = optionalAccess(control, 'signal');
	const timeout = optionalAccess(control, 'timeout');
	const timeoutSignal = () =>
		t.createCallExpression(
			t.createPropertyAccessExpression(
				t.createIdentifier('AbortSignal'),
				t.createIdentifier('timeout')
			),
			undefined,
			[timeout]
		);
	const both = t.createCallExpression(
		t.createPropertyAccessExpression(
			t.createIdentifier('AbortSignal'),
			t.createIdentifier('any')
		),
		undefined,
		[t.createArrayLiteralExpression([signal, timeoutSignal()])]
	);

	return t.createConditionalExpression(
		signal,
		t.createToken(SyntaxKind.QuestionToken),
		t.createConditionalExpression(
			timeout,
			t.createToken(SyntaxKind.QuestionToken),
			both,
			t.createToken(SyntaxKind.ColonToken),
			signal
		),
		t.createToken(SyntaxKind.ColonToken),
		t.createConditionalExpression(
			timeout,
			t.createToken(SyntaxKind.QuestionToken),
			timeoutSignal(),
			t.createToken(SyntaxKind.ColonToken),
			t.createIdentifier('undefined')
		)
	);
}

/**
 * Header entries plus a spread of caller-supplied headers.
 */
export function withRequestHeaders(
	entries: ObjectLiteralElementLike[],
	control: RequestControl | undefined
): ObjectLiteralElementLike[] {
	if (!control) return entries;
	return [
		...entries,
		t.createSpreadAssignment(optionalAccess(control, 'headers')),
	];
}

/** `auth?.["scheme"]` */
export function authAccess(auth: AuthArgument, scheme: string): Expression {
	return t.createElementAccessChain(
		t.createIdentifier(auth.name),
		t.createToken(SyntaxKind.QuestionDotToken),
		t.createStringLiteral(scheme)
	);
}

/**
 * Header entries (conditional spreads) for auth schemes sent as headers.
 */
export function authHeaderEntries(
	auth: AuthArgument
): ObjectLiteralElementLike[] {
	return auth.injections
		.filter((injection) => injection.location === 'header')
		.map((injection) => {
			const access = authAccess(auth, injection.scheme);
			const hasValue = t.createBinaryExpression(
				access,
				t.createToken(SyntaxKind.ExclamationEqualsToken),
				t.createToken(SyntaxKind.NullKeyword)
			);

			let value: Expression;
			let condition = hasValue;
			if (injection.kind === 'basic') {
				condition = t.createBinaryExpression(
					access,
					t.createToken(SyntaxKind.AmpersandAmpersandToken),
					t.createBinaryExpression(
						t.createTypeOfExpression(access),
						t.createToken(SyntaxKind.EqualsEqualsEqualsToken),
						t.createStringLiteral('object')
					)
				);
				const credentials = t.createTemplateExpression(
					t.createTemplateHead(''),
					[
						t.createTemplateSpan(
							t.createPropertyAccessExpression(access, 'username'),
							t.createTemplateMiddle(':')
						),
						t.createTemplateSpan(
							t.createPropertyAccessExpression(access, 'password'),
							t.createTemplateTail('')
						),
					]
				);
				value = t.createTemplateExpression(t.createTemplateHead('Basic '), [
					t.createTemplateSpan(
						t.createCallExpression(t.createIdentifier('btoa'), undefined, [
							credentials,
						]),
						t.createTemplateTail('')
					),
				]);
			} else if (injection.kind === 'bearer') {
				value = t.createTemplateExpression(t.createTemplateHead('Bearer '), [
					t.createTemplateSpan(
						t.createCallExpression(t.createIdentifier('String'), undefined, [
							access,
						]),
						t.createTemplateTail('')
					),
				]);
			} else {
				value = t.createCallExpression(
					t.createIdentifier('String'),
					undefined,
					[access]
				);
			}

			return t.createSpreadAssignment(
				t.createConditionalExpression(
					condition,
					t.createToken(SyntaxKind.QuestionToken),
					t.createObjectLiteralExpression(
						[
							t.createPropertyAssignment(
								t.createStringLiteral(injection.name),
								value
							),
						],
						false
					),
					t.createToken(SyntaxKind.ColonToken),
					t.createObjectLiteralExpression([], false)
				)
			);
		});
}

/**
 * Builds a `Cookie` header value from OpenAPI cookie parameters.
 * Undefined/null values are filtered out at runtime.
 */
export function cookieHeaderExpression(
	parameters: ParameterObject[],
	auth?: AuthArgument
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

	const authEntries = auth
		? auth.injections
				.filter((injection) => injection.location === 'cookie')
				.map((injection) => {
					const access = authAccess(auth, injection.scheme);
					return t.createConditionalExpression(
						t.createBinaryExpression(
							access,
							t.createToken(SyntaxKind.ExclamationEqualsToken),
							t.createToken(SyntaxKind.NullKeyword)
						),
						t.createToken(SyntaxKind.QuestionToken),
						t.createTemplateExpression(
							t.createTemplateHead(`${injection.name}=`),
							[
								t.createTemplateSpan(
									t.createCallExpression(
										t.createIdentifier('encodeURIComponent'),
										undefined,
										[
											t.createCallExpression(
												t.createIdentifier('String'),
												undefined,
												[access]
											),
										]
									),
									t.createTemplateTail('')
								),
							]
						),
						t.createToken(SyntaxKind.ColonToken),
						t.createStringLiteral('')
					);
				})
		: [];

	return t.createCallExpression(
		t.createPropertyAccessExpression(
			t.createCallExpression(
				t.createPropertyAccessExpression(
					t.createArrayLiteralExpression([...entries, ...authEntries], true),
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
	 * @param {AuthArgument} auth - Security credentials to inject (if any)
	 * @param {RequestControl} requestControl - Request options argument (if any)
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
		errorMode?: ErrorMode,
		auth?: AuthArgument,
		requestControl?: RequestControl
	): Statement[];
}
