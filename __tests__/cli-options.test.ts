import { describe, expect, it } from 'vitest';
import { toCliOverrides, toList } from '../src/cli/options.js';

describe('toList', () => {
	it('trims values and drops empty entries', () => {
		expect(toList(' pets , store ,')).toEqual(['pets', 'store']);
	});

	it('returns undefined when nothing is left', () => {
		expect(toList(' , ')).toBeUndefined();
		expect(toList(undefined)).toBeUndefined();
	});
});

describe('toCliOverrides', () => {
	it('keeps an explicit empty baseURL so server inference is disabled', () => {
		expect(toCliOverrides({ baseURL: '' }).baseURL).toBe('');
	});

	it('omits baseURL when the flag is absent', () => {
		expect('baseURL' in toCliOverrides({})).toBe(false);
	});

	it('maps the commander --typecheck flag to the config key', () => {
		expect(toCliOverrides({ typecheck: true }).typeCheck).toBe(true);
	});

	it('omits typeCheck when --typecheck is absent', () => {
		expect('typeCheck' in toCliOverrides({})).toBe(false);
	});

	it('passes through the remaining flags', () => {
		expect(
			toCliOverrides({
				spec: './openapi.json',
				output: './api.ts',
				adaptor: 'axios',
				errorMode: 'result',
				splitBy: 'tag',
				includeTags: 'pets',
				excludePaths: '/internal',
				verbose: true,
				watch: true,
				check: true,
				importClientSource: "import axios from 'axios'",
			})
		).toMatchObject({
			spec: './openapi.json',
			output: './api.ts',
			adaptor: 'axios',
			errorMode: 'result',
			splitBy: 'tag',
			includeTags: ['pets'],
			excludePaths: ['/internal'],
			verbose: true,
			watch: true,
			check: true,
			importClientSource: "import axios from 'axios'",
		});
	});
});
