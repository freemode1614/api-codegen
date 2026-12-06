/** Flags as commander hands them to the CLI action. */
export interface CliFlags {
	spec?: string;
	output?: string;
	adaptor?: 'fetch' | 'axios';
	errorMode?: 'throw' | 'result';
	splitBy?: 'tag';
	baseURL?: string;
	importClientSource?: string;
	watch?: boolean;
	/** Commander turns `--typecheck` into `typecheck`. */
	typecheck?: boolean;
	check?: boolean;
	includeTags?: string;
	excludeTags?: string;
	includePaths?: string;
	excludePaths?: string;
	header?: string[];
	timeout?: string;
	insecure?: boolean;
	verbose?: boolean;
	json?: boolean;
	manifest?: string;
	agentDocs?: string;
	tools?: string;
	config?: string;
}

/** `"a, b,"` → `['a', 'b']`; empty input → `undefined`. */
export function toList(value?: string): string[] | undefined {
	const list = value
		?.split(',')
		.map((item) => item.trim())
		.filter(Boolean);
	return list?.length ? list : undefined;
}

/**
 * Map commander flags to config overrides.
 *
 * `baseURL` is kept when explicitly empty: `''` disables server-URL inference
 * so generated paths stay relative for a caller-owned HTTP client.
 */
export function toCliOverrides(flags: CliFlags): Record<string, unknown> {
	const overrides: Record<string, unknown> = {};
	if (flags.spec) overrides.spec = flags.spec;
	if (flags.output) overrides.output = flags.output;
	if (flags.adaptor) overrides.adaptor = flags.adaptor;
	if (flags.errorMode) overrides.errorMode = flags.errorMode;
	if (flags.splitBy) overrides.splitBy = flags.splitBy;
	const includeTags = toList(flags.includeTags);
	if (includeTags) overrides.includeTags = includeTags;
	const excludeTags = toList(flags.excludeTags);
	if (excludeTags) overrides.excludeTags = excludeTags;
	const includePaths = toList(flags.includePaths);
	if (includePaths) overrides.includePaths = includePaths;
	const excludePaths = toList(flags.excludePaths);
	if (excludePaths) overrides.excludePaths = excludePaths;
	if (flags.baseURL !== undefined) overrides.baseURL = flags.baseURL;
	if (flags.verbose) overrides.verbose = flags.verbose;
	if (flags.watch) overrides.watch = flags.watch;
	if (flags.typecheck) overrides.typeCheck = flags.typecheck;
	if (flags.check) overrides.check = flags.check;
	if (flags.importClientSource)
		overrides.importClientSource = flags.importClientSource;

	return overrides;
}
