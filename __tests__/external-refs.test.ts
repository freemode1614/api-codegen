import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('undici', async () => {
	const actual = await vi.importActual<typeof import('undici')>('undici');
	return { ...actual, request: vi.fn() };
});

import { request } from 'undici';
import { codeGen } from '../src/openapi/index.js';

const mockedRequest = vi.mocked(request);

type Spec = Record<string, unknown>;

const rootSpec: Spec = {
	openapi: '3.0.0',
	info: { title: 'External refs', version: '1.0' },
	paths: {
		'/pets/{petId}': {
			get: {
				operationId: 'getPet',
				parameters: [
					{
						$ref: './params.yaml#/components/parameters/PetId',
					},
				],
				responses: {
					'200': {
						description: 'ok',
						content: {
							'application/json': {
								schema: { $ref: './pet.yaml#/components/schemas/Pet' },
							},
						},
					},
				},
			},
		},
	},
};

const petSpec: Spec = {
	components: {
		schemas: {
			Pet: {
				type: 'object',
				properties: {
					name: { type: 'string' },
					tag: { $ref: './tag.yaml#/Tag' },
					whole: { $ref: './whole.yaml' },
					friend: { $ref: './cycle-a.yaml#/Node' },
				},
			},
		},
	},
};

const tagSpec: Spec = {
	Tag: {
		type: 'object',
		properties: { label: { type: 'string' } },
	},
};

const wholeSpec: Spec = {
	type: 'object',
	properties: { id: { type: 'integer' } },
};

const paramsSpec: Spec = {
	components: {
		parameters: {
			PetId: {
				name: 'petId',
				in: 'path',
				required: true,
				schema: { type: 'string' },
			},
		},
	},
};

const cycleASpec: Spec = {
	Node: {
		type: 'object',
		properties: {
			value: { type: 'string' },
			next: { $ref: './cycle-b.yaml#/Node' },
		},
	},
};

const cycleBSpec: Spec = {
	Node: {
		type: 'object',
		properties: {
			value: { type: 'string' },
			prev: { $ref: './cycle-a.yaml#/Node' },
		},
	},
};

async function writeSpecs(root: string) {
	const specs: Record<string, Spec> = {
		'root.json': rootSpec,
		'pet.yaml': petSpec,
		'tag.yaml': tagSpec,
		'whole.yaml': wholeSpec,
		'params.yaml': paramsSpec,
		'cycle-a.yaml': cycleASpec,
		'cycle-b.yaml': cycleBSpec,
	};
	await Promise.all(
		Object.entries(specs).map(([name, spec]) =>
			fs.writeFile(path.join(root, name), JSON.stringify(spec))
		)
	);
}

describe('external $refs', () => {
	let tmpRoot: string;

	beforeEach(async () => {
		tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'apicodegen-refs-'));
		mockedRequest.mockReset();
		await writeSpecs(tmpRoot);
	});

	afterEach(async () => {
		await fs.rm(tmpRoot, { recursive: true, force: true });
		mockedRequest.mockReset();
	});

	it('bundles cross-file schemas, parameters and cyclic refs', async () => {
		const { code } = await codeGen({
			docURL: path.join(tmpRoot, 'root.json'),
			output: '',
		});

		expect(code).toContain('export type Pet =');
		expect(code).toContain('export type Tag =');
		expect(code).toContain('export type Whole =');
		expect(code).toContain('export type Node =');
		expect(code).toContain('getPetUsingGet(');
		expect(code).toContain('petId: string');
		expect(code).toContain('label?: string');
		expect(code).toContain('friend?: Node');
	});

	it('does not duplicate names used by the root document', async () => {
		await fs.writeFile(
			path.join(tmpRoot, 'root.json'),
			JSON.stringify({
				...rootSpec,
				components: {
					schemas: {
						Tag: { type: 'object', properties: { own: { type: 'string' } } },
					},
				},
			})
		);

		const { code } = await codeGen({
			docURL: path.join(tmpRoot, 'root.json'),
			output: '',
		});

		expect(code).toContain('export type Tag =');
		expect(code).toContain('export type Tag2 =');
	});

	it('fetches remote refs through undici and resolves relative to the spec URL', async () => {
		const remoteRoot = JSON.stringify({
			...rootSpec,
			paths: {
				'/remote': {
					get: {
						operationId: 'getRemote',
						responses: {
							'200': {
								description: 'ok',
								content: {
									'application/json': {
										schema: {
											$ref: 'schemas/remote.yaml#/Remote',
										},
									},
								},
							},
						},
					},
				},
			},
		});

		mockedRequest.mockImplementation((async (url: string) => {
			const body =
				url === 'https://example.com/spec.json'
					? remoteRoot
					: JSON.stringify({
							Remote: {
								type: 'object',
								properties: { id: { type: 'string' } },
							},
						});
			return { statusCode: 200, body: { text: async () => body } };
		}) as never);

		const { code } = await codeGen({
			docURL: 'https://example.com/spec.json',
			output: '',
		});

		expect(code).toContain('export type Remote =');
		expect(mockedRequest).toHaveBeenCalledWith(
			'https://example.com/schemas/remote.yaml',
			expect.anything()
		);
	});

	it('refuses file: refs coming from a remote document', async () => {
		mockedRequest.mockResolvedValue({
			statusCode: 200,
			body: {
				text: async () =>
					JSON.stringify({
						openapi: '3.0.0',
						info: { title: 'Remote', version: '1' },
						paths: {
							'/x': {
								get: {
									operationId: 'x',
									responses: {
										'200': {
											description: 'ok',
											content: {
												'application/json': {
													schema: { $ref: 'file:///etc/passwd' },
												},
											},
										},
									},
								},
							},
						},
					}),
			},
		} as never);

		await expect(
			codeGen({ docURL: 'https://example.com/spec.json', output: '' })
		).rejects.toThrow(/Refusing to resolve external \$ref/);
	});
});
