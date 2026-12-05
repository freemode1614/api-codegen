import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { codeGen } from '../npm/index.mjs';

const operationCount = Number(process.argv[2] ?? 1000);

const spec = {
	openapi: '3.1.0',
	info: { title: 'Benchmark API', version: '1.0.0' },
	paths: {},
	components: {
		schemas: {
			Item: {
				type: 'object',
				required: ['id', 'name'],
				properties: {
					id: { type: 'integer' },
					name: { type: 'string' },
					description: { type: 'string' },
					tags: { type: 'array', items: { type: 'string' } },
					status: { type: 'string', enum: ['active', 'archived'] },
				},
			},
		},
	},
};

for (let i = 0; i < operationCount; i++) {
	spec.paths[`/items/${i}/{id}`] = {
		get: {
			operationId: `getItem${i}`,
			tags: [`group${i % 10}`],
			parameters: [
				{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } },
			],
			responses: {
				200: {
					description: 'ok',
					content: {
						'application/json': {
							schema: { $ref: '#/components/schemas/Item' },
						},
					},
				},
			},
		},
	};
}

globalThis.gc?.();
const heapBefore = process.memoryUsage().heapUsed;
const started = performance.now();

const dir = await mkdtemp(path.join(tmpdir(), 'apicodegen-bench-'));
const specFile = path.join(dir, 'spec.json');
await writeFile(specFile, JSON.stringify(spec));
const { code, stats } = await codeGen({ docURL: specFile, output: '' });
await rm(dir, { recursive: true, force: true });

const durationMs = performance.now() - started;
const heapDeltaMb = (process.memoryUsage().heapUsed - heapBefore) / 1024 / 1024;

console.log(
	JSON.stringify(
		{
			operations: operationCount,
			endpoints: stats.endpoints,
			schemas: stats.schemas,
			durationMs: Math.round(durationMs),
			heapDeltaMb: Math.round(heapDeltaMb * 10) / 10,
			codeBytes: Buffer.byteLength(code),
		},
		null,
		2
	)
);
