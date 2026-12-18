import type { UploadFile } from "./client";
export function appendUpload(body: FormData, key: string, file: UploadFile) {
  if (!file.file) throw Error("Выберите файл ещё раз.");
  body.append(key, file.file, file.name);
}
