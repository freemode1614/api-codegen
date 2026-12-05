import { describe, expect, it } from 'vitest';
import type { PathsObject } from '../src/core/interface.js';
import { filterApis } from '../src/openapi/filter.js';

const apis: PathsObject = {
	'/pets': [
		{ method: 'get', tags: ['pets'], responses: [] },
		{ method: 'post', tags: ['pets', 'admin'], responses: [] },
	],
	'/admin/users': [{ method: 'get', tags: ['admin'], responses: [] }],
	'/health': [{ method: 'get', responses: [] }],
};

const methods = (paths: PathsObject) =>
	Object.fromEntries(
		Object.entries(paths).map(([path, ops]) => [
			path,
			ops.map((op) => `${op.method}:${(op.tags ?? []).join('+')}`),
		])
	);

describe('tag and path filters', () => {
	it('returns everything when no filter is set', () => {
		expect(filterApis(apis, {})).toEqual(apis);
	});

	it('keeps operations with an included tag and drops untagged ones', () => {
		expect(methods(filterApis(apis, { includeTags: ['admin'] }))).toEqual({
			'/pets': ['post:pets+admin'],
			'/admin/users': ['get:admin'],
		});
	});

	it('matches an operation when any of its tags is included', () => {
		expect(methods(filterApis(apis, { includeTags: ['pets'] }))).toEqual({
			'/pets': ['get:pets', 'post:pets+admin'],
		});
	});

	it('drops operations with an excluded tag', () => {
		expect(methods(filterApis(apis, { excludeTags: ['admin'] }))).toEqual({
			'/pets': ['get:pets'],
			'/health': ['get:'],
		});
	});

	it('keeps and drops paths by prefix', () => {
		expect(methods(filterApis(apis, { includePaths: ['/admin'] }))).toEqual({
			'/admin/users': ['get:admin'],
		});
		expect(methods(filterApis(apis, { excludePaths: ['/pets'] }))).toEqual({
			'/admin/users': ['get:admin'],
			'/health': ['get:'],
		});
	});

	it('applies tag and path filters together', () => {
		expect(
			methods(
				filterApis(apis, { includeTags: ['admin'], excludePaths: ['/admin'] })
			)
		).toEqual({ '/pets': ['post:pets+admin'] });
	});

	it('lets an excluded tag win over an included one', () => {
		expect(
			methods(
				filterApis(apis, { includeTags: ['admin'], excludeTags: ['admin'] })
			)
		).toEqual({});
	});

	it('lets excludePaths win over includePaths', () => {
		expect(
			methods(
				filterApis(apis, {
					includePaths: ['/admin'],
					excludePaths: ['/admin/users'],
				})
			)
		).toEqual({});
	});

	it('matches paths by prefix, so /pet also selects /pets', () => {
		expect(methods(filterApis(apis, { includePaths: ['/pet'] }))).toEqual({
			'/pets': ['get:pets', 'post:pets+admin'],
		});
	});

	it('treats empty filter arrays as no filter', () => {
		expect(
			filterApis(apis, {
				includeTags: [],
				excludeTags: [],
				includePaths: [],
				excludePaths: [],
			})
		).toEqual(apis);
	});

	it('matches tags case-sensitively and drops untagged operations only when including tags', () => {
		expect(methods(filterApis(apis, { includeTags: ['Pets'] }))).toEqual({});
		expect(methods(filterApis(apis, { excludeTags: ['pets'] }))).toEqual({
			'/admin/users': ['get:admin'],
			'/health': ['get:'],
		});
	});
});
