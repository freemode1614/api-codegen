import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { codeGen } from '../npm/index.mjs';

const exec = promisify(execFile);
const TS_MIN = '5.5.4';

const specs = [
	'api-docs/openapi/3.1/json/petstore.json',
	'api-docs/openapi/3.0/json/file-uploads.json',
];

const dir = await mkdtemp(path.join(tmpdir(), 'apicodegen-ts-min-'));
try {
	const files = [];
	for (const [index, spec] of specs.entries()) {
		const { code } = await codeGen({
			docURL: path.resolve(spec),
			output: '',
		});
		const file = path.join(dir, `api-${index}.ts`);
		await writeFile(file, code);
		files.push(file);
	}

	await exec(
		'npx',
		[
			'-y',
			'-p',
			`typescript@${TS_MIN}`,
			'tsc',
			...files,
			'--noEmit',
			'--skipLibCheck',
			'--lib',
			'ES2022,DOM',
		],
		{ stdio: 'inherit' }
	);
	console.log(`Generated code type-checks with TypeScript ${TS_MIN}`);
} finally {
	await rm(dir, { recursive: true, force: true });
}
