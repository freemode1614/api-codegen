import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** A generated file that is missing from disk or does not match. */
export interface DriftIssue {
	file: string;
	reason: 'missing' | 'differs';
}

/**
 * Compare generated output against what is already on disk.
 *
 * @param expected - Generated code, plus the per-file map when split by tag.
 * @param output - Output file, or directory when `files` is present.
 * @returns One issue per missing or changed file; empty means in sync.
 */
export async function findDrift(
	expected: { code: string; files?: Record<string, string> },
	output: string
): Promise<DriftIssue[]> {
	const entries = expected.files
		? Object.entries(expected.files)
		: [['', expected.code] as const];
	const issues: DriftIssue[] = [];

	for (const [name, content] of entries) {
		const file = name ? join(output, name) : output;
		let actual: string;
		try {
			actual = await readFile(file, 'utf8');
		} catch {
			issues.push({ file, reason: 'missing' });
			continue;
		}
		if (actual !== content) issues.push({ file, reason: 'differs' });
	}

	return issues;
}
