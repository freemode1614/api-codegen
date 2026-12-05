import { execaCommand } from 'execa';

/**
 * Type-check a generated file with the project's TypeScript.
 *
 * @param filePath - Path to the generated file.
 * @returns Collected error messages; an empty array means success.
 */
export async function runTypeCheck(filePath: string): Promise<string[]> {
	try {
		await execaCommand(`npx tsc ${filePath} --noEmit`, { shell: true });
		return [];
	} catch (error) {
		return [error instanceof Error ? error.message : String(error)];
	}
}
