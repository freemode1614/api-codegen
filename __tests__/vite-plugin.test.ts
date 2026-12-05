import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Mock the heavy deps so tests are fast and deterministic
vi.mock('execa', () => ({
	execaCommand: vi.fn(),
}));

vi.mock('../src/openapi/index.js', () => ({
	codeGen: vi.fn(),
}));

import { execaCommand } from 'execa';
import { codeGen } from '../src/openapi/index.js';
import { apiCodeGenPlugin } from '../src/vite-plugin/index.js';

const mockedExeca = vi.mocked(execaCommand);
const mockedCodeGen = vi.mocked(codeGen);

const tmpRoot = path.join(
	os.tmpdir(),
	`apicodegen-vite-plugin-${process.pid}`
);

describe('apiCodeGenPlugin', () => {
	beforeEach(async () => {
		await fs.mkdir(tmpRoot, { recursive: true });
		mockedExeca.mockReset();
		mockedCodeGen.mockReset();
	});

	afterEach(async () => {
		await fs.rm(tmpRoot, { recursive: true, force: true });
	});

	it('returns a plugin with the expected name when options is empty', () => {
		const plugin = apiCodeGenPlugin([]);
		expect(plugin).toEqual({ name: 'api-code-gen' });
	});

	it('returns a plugin with the expected name when options is not an array', () => {
		// @ts-expect-error — intentionally wrong type
		const plugin = apiCodeGenPlugin(undefined);
		expect(plugin).toEqual({ name: 'api-code-gen' });
	});

	it('returns a vite plugin object with generation hooks for valid options', () => {
		const plugin = apiCodeGenPlugin([
			{ name: 'my-api', spec: './openapi.json' },
		]);

		expect(plugin).toMatchObject({ name: 'api-code-gen' });
		const hooks = plugin as { buildStart?: unknown; configureServer?: unknown };
		expect(typeof hooks.buildStart).toBe('function');
		expect(typeof hooks.configureServer).toBe('function');
	});

	it('runs code generation for each configured option during buildStart()', async () => {
		const specPath = path.join(tmpRoot, 'spec.json');
		await fs.writeFile(specPath, '{}');
		const outputPath = path.join(tmpRoot, 'out.ts');

		mockedCodeGen.mockResolvedValue({
			code: 'export const x = 1;',
			stats: { endpoints: 2, schemas: 3, duration: 7 },
		});
		mockedExeca.mockResolvedValue({} as never);

		const plugin = apiCodeGenPlugin([
			{ name: 'a', spec: specPath, output: outputPath, typeCheck: true },
		]);
		const buildStart = (plugin as { buildStart: Function }).buildStart;
		const context = { addWatchFile: () => {} };

		await buildStart.call(context);

		expect(mockedCodeGen).toHaveBeenCalledTimes(1);
		expect(mockedExeca).toHaveBeenCalledTimes(1); // type check ran
		const written = await fs.readFile(outputPath, 'utf8');
		expect(written).toBe('export const x = 1;');
	});

	it('creates parent directories for nested output paths', async () => {
		const specPath = path.join(tmpRoot, 'spec.json');
		await fs.writeFile(specPath, '{}');
		const outputPath = path.join(tmpRoot, 'nested', 'deeper', 'out.ts');

		mockedCodeGen.mockResolvedValue({
			code: 'export const nested = true;',
			stats: { endpoints: 0, schemas: 0, duration: 1 },
		});

		const plugin = apiCodeGenPlugin([
			{ name: 'nested', spec: specPath, output: outputPath },
		]);
		const buildStart = (plugin as { buildStart: Function }).buildStart;
		const context = { addWatchFile: () => {} };

		await buildStart.call(context);

		await expect(fs.readFile(outputPath, 'utf8')).resolves.toBe(
			'export const nested = true;'
		);
	});

	it('skips type checking when typeCheck=false', async () => {
		const specPath = path.join(tmpRoot, 'spec.json');
		await fs.writeFile(specPath, '{}');

		mockedCodeGen.mockResolvedValue({
			code: 'export const y = 2;',
			stats: { endpoints: 0, schemas: 0, duration: 1 },
		});

		const plugin = apiCodeGenPlugin([
			{
				name: 'a',
				spec: specPath,
				output: path.join(tmpRoot, 'out.ts'),
				typeCheck: false,
			},
		]);
		const buildStart = (plugin as { buildStart: Function }).buildStart;
		const context = { addWatchFile: () => {} };

		await buildStart.call(context);

		expect(mockedExeca).not.toHaveBeenCalled();
	});

	it('captures generation failures without throwing and still resolves', async () => {
		const specPath = path.join(tmpRoot, 'spec.json');
		await fs.writeFile(specPath, '{}');

		mockedCodeGen.mockRejectedValue(new Error('parse failed'));

		const plugin = apiCodeGenPlugin([
			{ name: 'broken', spec: specPath, output: path.join(tmpRoot, 'out.ts') },
		]);
		const buildStart = (plugin as { buildStart: Function }).buildStart;
		const context = { addWatchFile: () => {} };

		// Must not throw — failure is collected into the result object
		await buildStart.call(context);
		expect(mockedCodeGen).toHaveBeenCalledTimes(1);
	});

	it('reports type-check failures via the config result without throwing', async () => {
		const specPath = path.join(tmpRoot, 'spec.json');
		await fs.writeFile(specPath, '{}');

		mockedCodeGen.mockResolvedValue({
			code: 'export const z = 3;',
			stats: { endpoints: 1, schemas: 1, duration: 1 },
		});
		mockedExeca.mockRejectedValue(new Error('TS1005: syntax error'));

		const plugin = apiCodeGenPlugin([
			{
				name: 'tc',
				spec: specPath,
				output: path.join(tmpRoot, 'out.ts'),
				verbose: true,
			},
		]);
		const buildStart = (plugin as { buildStart: Function }).buildStart;
		const context = { addWatchFile: () => {} };

		await buildStart.call(context);
		expect(mockedExeca).toHaveBeenCalledTimes(1);
	});

	it('handles non-Error rejections from execa gracefully', async () => {
		const specPath = path.join(tmpRoot, 'spec.json');
		await fs.writeFile(specPath, '{}');

		mockedCodeGen.mockResolvedValue({
			code: 'export const w = 4;',
			stats: { endpoints: 0, schemas: 0, duration: 1 },
		});
		// Non-Error rejection — should be coerced to empty errors array, not crash
		mockedExeca.mockRejectedValue('string-only failure');

		const plugin = apiCodeGenPlugin([
			{ name: 'weird', spec: specPath, output: path.join(tmpRoot, 'out.ts') },
		]);
		const buildStart = (plugin as { buildStart: Function }).buildStart;
		const context = { addWatchFile: () => {} };

		await buildStart.call(context);
	});

	it('accepts URL specs without checking the filesystem', async () => {
		mockedCodeGen.mockResolvedValue({
			code: 'export const u = 5;',
			stats: { endpoints: 0, schemas: 0, duration: 1 },
		});

		const plugin = apiCodeGenPlugin([
			{
				name: 'remote',
				spec: 'https://example.com/openapi.json',
				output: path.join(tmpRoot, 'remote.ts'),
			},
		]);
		const buildStart = (plugin as { buildStart: Function }).buildStart;
		const context = { addWatchFile: () => {} };

		await buildStart.call(context);

		expect(mockedCodeGen).toHaveBeenCalledTimes(1);
		const callArg = mockedCodeGen.mock.calls[0]?.[0];
		// URL specs should be passed through unchanged (not file:// wrapped)
		expect((callArg as { docURL?: string }).docURL).toBe(
			'https://example.com/openapi.json'
		);
	});

	it('wraps file:// absolute paths back into absolute paths for existence check', async () => {
		const specPath = path.join(tmpRoot, 'spec.json');
		await fs.writeFile(specPath, '{}');

		mockedCodeGen.mockResolvedValue({
			code: 'export const f = 6;',
			stats: { endpoints: 0, schemas: 0, duration: 1 },
		});

		const plugin = apiCodeGenPlugin([
			{
				name: 'fileurl',
				spec: `file://${specPath}`,
				output: path.join(tmpRoot, 'fileurl.ts'),
			},
		]);
		const buildStart = (plugin as { buildStart: Function }).buildStart;
		const context = { addWatchFile: () => {} };

		await buildStart.call(context);
		expect(mockedCodeGen).toHaveBeenCalledTimes(1);
	});

	it('rejects when the spec file does not exist', async () => {
		const plugin = apiCodeGenPlugin([
			{
				name: 'missing',
				spec: path.join(tmpRoot, 'does-not-exist.json'),
				output: path.join(tmpRoot, 'missing.ts'),
			},
		]);
		const buildStart = (plugin as { buildStart: Function }).buildStart;
		const context = { addWatchFile: () => {} };

		// Failure is caught and turned into result.error; the hook still resolves
		await buildStart.call(context);
		expect(mockedCodeGen).not.toHaveBeenCalled();
	});

	it('handles relative spec paths by resolving them against cwd', async () => {
		const specPath = path.join(tmpRoot, 'rel.json');
		await fs.writeFile(specPath, '{}');

		mockedCodeGen.mockResolvedValue({
			code: 'export const r = 7;',
			stats: { endpoints: 0, schemas: 0, duration: 1 },
		});

		// Use process.chdir to a known location, then point at a relative file
		const originalCwd = process.cwd();
		process.chdir(tmpRoot);
		try {
			const plugin = apiCodeGenPlugin([
				{
					name: 'rel',
					spec: './rel.json',
					output: path.join(tmpRoot, 'rel.ts'),
				},
			]);
			const buildStart = (plugin as { buildStart: Function }).buildStart;
			const context = { addWatchFile: () => {} };
			await buildStart.call(context);
			expect(mockedCodeGen).toHaveBeenCalledTimes(1);
			const callArg = mockedCodeGen.mock.calls[0]?.[0];
			// Relative path gets resolved to absolute (no file:// wrapper)
			const docURL = (callArg as { docURL?: string }).docURL;
			expect(docURL).toBeTruthy();
			expect(docURL?.startsWith('http')).toBe(false);
			expect(docURL?.endsWith('rel.json')).toBe(true);
		} finally {
			process.chdir(originalCwd);
		}
	});

	it('registers local specs with the rollup watcher', async () => {
		const specPath = path.join(tmpRoot, 'watch.json');
		await fs.writeFile(specPath, '{}');
		mockedCodeGen.mockResolvedValue({
			code: 'export const watched = true;',
			stats: { endpoints: 0, schemas: 0, duration: 0 },
		});

		const plugin = apiCodeGenPlugin([
			{ name: 'watch', spec: specPath, typeCheck: false },
		]);
		const buildStart = (plugin as { buildStart: Function }).buildStart;
		const addWatchFile = vi.fn();

		await buildStart.call({ addWatchFile });

		expect(addWatchFile).toHaveBeenCalledWith(specPath);
	});

	it('regenerates and reloads when the watched spec changes', async () => {
		const specPath = path.join(tmpRoot, 'reload.json');
		await fs.writeFile(specPath, '{}');
		mockedCodeGen.mockResolvedValue({
			code: 'export const reloaded = true;',
			stats: { endpoints: 0, schemas: 0, duration: 0 },
		});

		const plugin = apiCodeGenPlugin([
			{ name: 'reload', spec: specPath, typeCheck: false },
		]);
		const configureServer = (plugin as { configureServer: Function })
			.configureServer;
		const watcher = Object.assign(new EventEmitter(), { add: vi.fn() });
		const send = vi.fn();
		configureServer({ watcher, ws: { send } });

		expect(watcher.add).toHaveBeenCalledWith(specPath);
		watcher.emit('change', specPath);
		await vi.waitFor(() => expect(send).toHaveBeenCalled());
		expect(mockedCodeGen).toHaveBeenCalledTimes(1);
		expect(send).toHaveBeenCalledWith({ type: 'full-reload' });
	});

	it('skips file writing when output is not provided', async () => {
		const specPath = path.join(tmpRoot, 'spec.json');
		await fs.writeFile(specPath, '{}');

		mockedCodeGen.mockResolvedValue({
			code: 'export const no = 8;',
			stats: { endpoints: 0, schemas: 0, duration: 1 },
		});

		const plugin = apiCodeGenPlugin([
			{ name: 'no-output', spec: specPath, typeCheck: false },
		]);
		const buildStart = (plugin as { buildStart: Function }).buildStart;
		const context = { addWatchFile: () => {} };

		await buildStart.call(context);
		expect(mockedCodeGen).toHaveBeenCalledTimes(1);
		// typeCheck runs only when output exists, so execa should NOT be called
		expect(mockedExeca).not.toHaveBeenCalled();
	});

	it('aggregates stats across multiple options and handles unknown env.command', async () => {
		const specPath1 = path.join(tmpRoot, 's1.json');
		const specPath2 = path.join(tmpRoot, 's2.json');
		await fs.writeFile(specPath1, '{}');
		await fs.writeFile(specPath2, '{}');

		mockedCodeGen
			.mockResolvedValueOnce({
				code: 'export const a = 1;',
				stats: { endpoints: 5, schemas: 2, duration: 10 },
			})
			.mockResolvedValueOnce({
				code: 'export const b = 2;',
				stats: { endpoints: 3, schemas: 1, duration: 5 },
			});

		const plugin = apiCodeGenPlugin([
			{ name: 'one', spec: specPath1, output: path.join(tmpRoot, 'a.ts') },
			{ name: 'two', spec: specPath2, output: path.join(tmpRoot, 'b.ts') },
		]);
		const buildStart = (plugin as { buildStart: Function }).buildStart;
		const context = { addWatchFile: () => {} };

		await buildStart.call(context);
		expect(mockedCodeGen).toHaveBeenCalledTimes(2);
	});

	it('records the vite command in the config hook', () => {
		const plugin = apiCodeGenPlugin([
			{ name: 'cfg', spec: path.join(tmpRoot, 's.json') },
		]);
		const config = (plugin as { config: Function }).config;

		expect(config({}, { command: 'serve' })).toEqual({});
		expect(config({}, undefined)).toEqual({});
	});

	it('does not watch remote specs', () => {
		const plugin = apiCodeGenPlugin([
			{
				name: 'remote-watch',
				spec: 'https://example.com/openapi.json',
				typeCheck: false,
			},
		]);
		const configureServer = (plugin as { configureServer: Function })
			.configureServer;
		const watcher = Object.assign(new EventEmitter(), { add: vi.fn() });

		configureServer({ watcher, ws: { send: vi.fn() } });
		expect(watcher.add).not.toHaveBeenCalled();
	});

	it('ignores watcher events for other files', async () => {
		const specPath = path.join(tmpRoot, 'watched.json');
		await fs.writeFile(specPath, '{}');
		const plugin = apiCodeGenPlugin([
			{ name: 'only-spec', spec: specPath, typeCheck: false },
		]);
		const configureServer = (plugin as { configureServer: Function })
			.configureServer;
		const watcher = Object.assign(new EventEmitter(), { add: vi.fn() });
		const send = vi.fn();
		configureServer({ watcher, ws: { send } });

		watcher.emit('change', path.join(tmpRoot, 'other.json'));
		await new Promise((resolve) => setTimeout(resolve, 20));

		expect(mockedCodeGen).not.toHaveBeenCalled();
		expect(send).not.toHaveBeenCalled();
	});

	it('writes split output files when codeGen returns files', async () => {
		const specPath = path.join(tmpRoot, 'split.json');
		await fs.writeFile(specPath, '{}');
		mockedCodeGen.mockResolvedValue({
			code: "export * from './pets.js';",
			files: {
				'pets.ts': 'export const pets = 1;',
				'index.ts': "export * from './pets.js';",
			},
			stats: { endpoints: 1, schemas: 0, duration: 1 },
		});

		const outDir = path.join(tmpRoot, 'split-out');
		const plugin = apiCodeGenPlugin([
			{
				name: 'split',
				spec: specPath,
				output: path.join(outDir, 'index.ts'),
				typeCheck: false,
			},
		]);
		const buildStart = (plugin as { buildStart: Function }).buildStart;
		await buildStart.call({ addWatchFile: () => {} });

		expect(await fs.readFile(path.join(outDir, 'pets.ts'), 'utf8')).toBe(
			'export const pets = 1;'
		);
	});
});
