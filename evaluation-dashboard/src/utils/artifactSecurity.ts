import fs from 'node:fs';
import path from 'node:path';

export const ALLOWED_ARTIFACT_EXTENSIONS = new Set(['.json', '.jsonl', '.md', '.csv']);

export type SafePathResolution =
  | { ok: true; filePath: string; extension: string }
  | { ok: false; statusCode: 400 | 403 | 404 | 405; reason: string };

/**
 * Strictly resolve a /evaluation/* request URL to an approved, read-only file
 * inside evalRootDir. Prevents path traversal, encoded traversal, null bytes,
 * directory listing, symlink escapes, and unapproved file extensions.
 */
export function resolveSafeEvaluationPath(
  requestUrl: string,
  method: string,
  evalRootDir: string
): SafePathResolution {
  if (method !== 'GET') {
    return { ok: false, statusCode: 405, reason: 'Method not allowed; read-only GET only.' };
  }

  const rawPath = requestUrl.split('?')[0].split('#')[0];
  if (!rawPath.startsWith('/evaluation/')) {
    return { ok: false, statusCode: 404, reason: 'Not an evaluation artifact path.' };
  }

  let decodedRel: string;
  try {
    decodedRel = decodeURIComponent(rawPath.slice('/evaluation/'.length));
  } catch {
    return { ok: false, statusCode: 400, reason: 'Malformed URL encoding.' };
  }

  if (
    !decodedRel ||
    decodedRel.includes('\0') ||
    decodedRel.includes('\\') ||
    decodedRel.split('/').some((seg) => seg === '..' || seg === '.')
  ) {
    return { ok: false, statusCode: 403, reason: 'Invalid or traversal path rejected.' };
  }

  const ext = path.extname(decodedRel).toLowerCase();
  if (!ALLOWED_ARTIFACT_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      statusCode: 403,
      reason: `Disallowed artifact extension "${ext || 'none'}".`
    };
  }

  if (!fs.existsSync(evalRootDir)) {
    return { ok: false, statusCode: 404, reason: 'Evaluation root directory not found.' };
  }

  const realRoot = fs.realpathSync(evalRootDir);
  const candidate = path.resolve(realRoot, decodedRel);

  if (!candidate.startsWith(realRoot + path.sep)) {
    return { ok: false, statusCode: 403, reason: 'Path escapes evaluation directory.' };
  }

  if (!fs.existsSync(candidate)) {
    return { ok: false, statusCode: 404, reason: 'Artifact not found.' };
  }

  const realTarget = fs.realpathSync(candidate);
  if (!realTarget.startsWith(realRoot + path.sep)) {
    return { ok: false, statusCode: 403, reason: 'Symlink escapes evaluation directory.' };
  }

  const stat = fs.statSync(realTarget);
  if (!stat.isFile()) {
    return { ok: false, statusCode: 403, reason: 'Directory listing is forbidden.' };
  }

  return { ok: true, filePath: realTarget, extension: ext };
}

/**
 * Copy only approved read-only artifact files (.json, .jsonl, .md, .csv)
 * into dist/evaluation during production build. Never writes to srcDir.
 */
export function copyApprovedEvaluationArtifacts(srcDir: string, destDir: string): number {
  if (!fs.existsSync(srcDir)) return 0;
  let copied = 0;

  const walkAndCopy = (currentSrc: string, currentDest: string) => {
    for (const entry of fs.readdirSync(currentSrc, { withFileTypes: true })) {
      const srcPath = path.join(currentSrc, entry.name);
      const destPath = path.join(currentDest, entry.name);
      if (entry.isDirectory()) {
        walkAndCopy(srcPath, destPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (ALLOWED_ARTIFACT_EXTENSIONS.has(ext)) {
          fs.mkdirSync(path.dirname(destPath), { recursive: true });
          fs.copyFileSync(srcPath, destPath);
          copied++;
        }
      }
    }
  };

  walkAndCopy(srcDir, destDir);
  return copied;
}
