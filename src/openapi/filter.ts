import type { OperationObject, PathsObject } from '../core/interface.js';

/** Tag and path filters; an empty list means "no filter". */
export interface ApiFilters {
	includeTags?: string[];
	excludeTags?: string[];
	includePaths?: string[];
	excludePaths?: string[];
}

function matchesPrefix(path: string, prefixes: string[] | undefined): boolean {
	return (
		!!prefixes?.length && prefixes.some((prefix) => path.startsWith(prefix))
	);
}

/**
 * Keep only the operations selected by tag and path filters.
 *
 * Paths use prefix matching (`/admin` covers `/admin/users`). Operations with
 * no tags are kept only when no `includeTags` filter is active.
 */
export function filterApis(
	apis: PathsObject,
	filters: ApiFilters
): PathsObject {
	const keepTag = (op: OperationObject): boolean => {
		const tags = op.tags ?? [];
		if (
			filters.includeTags?.length &&
			!tags.some((tag) => filters.includeTags?.includes(tag))
		) {
			return false;
		}
		if (
			filters.excludeTags?.length &&
			tags.some((tag) => filters.excludeTags?.includes(tag))
		) {
			return false;
		}
		return true;
	};

	const filtered: PathsObject = {};
	for (const [path, operations] of Object.entries(apis)) {
		if (
			filters.includePaths?.length &&
			!matchesPrefix(path, filters.includePaths)
		) {
			continue;
		}
		if (matchesPrefix(path, filters.excludePaths)) continue;

		const kept = operations.filter(keepTag);
		if (kept.length > 0) filtered[path] = kept;
	}

	return filtered;
}
