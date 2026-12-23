import { File } from "expo-file-system";
import type { UploadFile } from "./client";

// Expo fetch reads file bytes. A plain {uri, name, type} part fails before HTTP.
export function appendUpload(body: FormData, key: string, file: UploadFile) {
  if (file.file) body.append(key, file.file, file.name);
  else body.append(key, new File(file.uri));
}
