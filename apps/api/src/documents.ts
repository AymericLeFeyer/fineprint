import fs from 'node:fs';
import path from 'node:path';
import mammoth from 'mammoth';
import { config } from './config.ts';
import { badRequest } from './errors.ts';

export const MAX_FILE_BYTES = 30 * 1024 * 1024;

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Les formats admis, reconnus par l'extension quand le navigateur envoie un type vague. */
const byExtension: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': DOCX,
  '.txt': 'text/plain',
  '.md': 'text/markdown',
};

export const resolveMime = (fileName: string, declared: string): string => {
  const fromExt = byExtension[path.extname(fileName).toLowerCase()];
  if (fromExt) return fromExt;
  if (Object.values(byExtension).includes(declared)) return declared;
  throw badRequest('Format non pris en charge : PDF, Word (.docx), .txt ou .md.');
};

const filePath = (contractId: string): string => path.join(config.filesDir, contractId);

/**
 * Range le fichier et en tire le texte. Un PDF garde un texte vide : il part tel quel à
 * Claude, qui lit la mise en page, les tableaux et les annexes scannées mieux qu'un
 * extracteur ne le ferait.
 */
export const storeFile = async (
  contractId: string,
  data: Buffer,
  mime: string,
): Promise<string> => {
  if (data.length === 0) throw badRequest('Le fichier est vide.');
  if (mime === 'application/pdf' && data.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw badRequest("Ce fichier n'est pas un PDF valide.");
  }
  let text = '';
  if (mime === DOCX) {
    try {
      text = (await mammoth.extractRawText({ buffer: data })).value.trim();
    } catch {
      throw badRequest('Impossible de lire ce fichier Word.');
    }
  } else if (mime.startsWith('text/')) {
    text = data.toString('utf8').trim();
  }
  fs.writeFileSync(filePath(contractId), data);
  return text;
};

export const readFile = (contractId: string): Buffer | null => {
  const target = filePath(contractId);
  return fs.existsSync(target) ? fs.readFileSync(target) : null;
};

export const removeFile = (contractId: string): void => {
  fs.rmSync(filePath(contractId), { force: true });
};
