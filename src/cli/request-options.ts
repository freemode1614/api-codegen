import type { FetchDocRequestInit } from '../core/interface.js';

export interface CLIRequestInput {
	/** Raw `--header "Key: Value"` values. */
	header?: string[];
	/** Raw `--timeout` value in milliseconds. */
	timeout?: string;
	insecure?: boolean;
}

/**
 * Turn the spec-fetch CLI flags into undici request options.
 *
 * @throws When a header has no `Key: Value` shape or the timeout is invalid.
 */
export function parseRequestOptions(
	input: CLIRequestInput
): FetchDocRequestInit {
	const options: FetchDocRequestInit = {};

	if (input.header?.length) {
		const headers: Record<string, string> = {};
		for (const raw of input.header) {
			const separator = raw.indexOf(':');
			const key = separator > 0 ? raw.slice(0, separator).trim() : '';
			if (!key) {
				throw new Error(`Invalid --header "${raw}": expected "Key: Value"`);
			}
			headers[key] = raw.slice(separator + 1).trim();
		}
		options.headers = headers;
	}

	if (input.timeout !== undefined) {
		const ms = Number(input.timeout);
		if (!Number.isFinite(ms) || ms <= 0) {
			throw new Error(
				`Invalid --timeout "${input.timeout}": expected positive milliseconds`
			);
		}
		options.headersTimeout = ms;
		options.bodyTimeout = ms;
	}

	if (input.insecure) options.insecure = true;

	return options;
}

/** Overlay CLI fetch options on config options, merging headers. */
export function mergeRequestOptions(
	base: FetchDocRequestInit | undefined,
	override: FetchDocRequestInit
): FetchDocRequestInit {
	const headers =
		base?.headers || override.headers
			? { ...base?.headers, ...override.headers }
			: undefined;
	return { ...base, ...override, ...(headers ? { headers } : {}) };
}
