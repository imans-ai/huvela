/**
 * A file chosen in a form, as the routes take it: its name and its bytes in base64. Pure browser
 * code (no Nuxt runtime import).
 */
export interface UploadFile {
  readonly name: string;
  readonly content: string;
}

/** The largest file a form sends (the server refuses more than 5 MB once decoded). */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/** Reads a chosen file into the shape the routes take. */
export function toUpload(file: File): Promise<UploadFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve({ name: file.name, content: result.slice(result.indexOf(',') + 1) });
    };
    reader.readAsDataURL(file);
  });
}
