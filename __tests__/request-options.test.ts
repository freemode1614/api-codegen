import { describe, expect, it } from 'vitest';
import {
	mergeRequestOptions,
	parseRequestOptions,
} from '../src/cli/request-options.js';

describe('spec fetch CLI options', () => {
	it('parses repeated headers and trims key and value', () => {
		expect(
			parseRequestOptions({
				header: ['Authorization: Bearer abc', 'X-Env:staging'],
			})
		).toEqual({
			headers: {
				Authorization: 'Bearer abc',
				'X-Env': 'staging',
			},
		});
	});

	it('maps timeout to both undici timeouts and sets insecure', () => {
		expect(parseRequestOptions({ timeout: '2500', insecure: true })).toEqual({
			headersTimeout: 2500,
			bodyTimeout: 2500,
			insecure: true,
		});
	});

	it('returns no options when no flag is set', () => {
		expect(parseRequestOptions({})).toEqual({});
	});

	it('rejects malformed headers and timeouts', () => {
		expect(() => parseRequestOptions({ header: ['nope'] })).toThrow(
			/expected "Key: Value"/
		);
		expect(() => parseRequestOptions({ header: [' : value'] })).toThrow(
			/expected "Key: Value"/
		);
		expect(() => parseRequestOptions({ header: [''] })).toThrow(
			/expected "Key: Value"/
		);
		expect(() => parseRequestOptions({ timeout: '0' })).toThrow(/positive/);
		expect(() => parseRequestOptions({ timeout: '-5' })).toThrow(/positive/);
		expect(() => parseRequestOptions({ timeout: 'soon' })).toThrow(/positive/);
	});

	it('keeps colons in header values and lets the last duplicate win', () => {
		expect(
			parseRequestOptions({
				header: ['Authorization: Bearer a:b', 'X-Tag: one', 'X-Tag: two'],
			})
		).toEqual({
			headers: { Authorization: 'Bearer a:b', 'X-Tag': 'two' },
		});
	});

	it('omits insecure when the flag is false', () => {
		expect(parseRequestOptions({ insecure: false })).toEqual({});
	});

	it('merges into an absent base config', () => {
		expect(
			mergeRequestOptions(undefined, { headers: { 'X-CLI': '1' } })
		).toEqual({ headers: { 'X-CLI': '1' } });
	});

	it('lets CLI options win while merging headers with config', () => {
		expect(
			mergeRequestOptions(
				{ headers: { 'X-Config': '1', 'X-Both': 'config' }, insecure: true },
				{ headers: { 'X-CLI': '2', 'X-Both': 'cli' }, headersTimeout: 100 }
			)
		).toEqual({
			headers: { 'X-Config': '1', 'X-Both': 'cli', 'X-CLI': '2' },
			insecure: true,
			headersTimeout: 100,
		});
	});
});
