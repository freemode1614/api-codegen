import { describe, expect, it } from 'vitest';
import * as api from '../src/index.js';

// Freezes the runtime export surface for the v1.0 contract. Adding an export
// is backwards-compatible; removing or renaming one updates this snapshot and
// must be treated as a breaking change.
describe('public API', () => {
	it('keeps the runtime export surface stable', () => {
		expect(Object.keys(api).sort()).toMatchSnapshot();
	});
});
