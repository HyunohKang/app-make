import { getDocumentAsync } from "expo-document-picker";

import type { EdfFileToUpload } from "./sessions";

/** Opens the system file picker for one EDF research file, or null if cancelled. */
export async function pickEdfFile(): Promise<EdfFileToUpload | null> {
  const result = await getDocumentAsync({
    copyToCacheDirectory: true,
    // EDF has no registered MIME type, so the picker cannot filter by type;
    // the server validates the file's own header instead.
    type: "*/*",
  });

  if (result.canceled) {
    return null;
  }

  const [asset] = result.assets;

  if (!asset) {
    return null;
  }

  return { mimeType: asset.mimeType, name: asset.name, uri: asset.uri };
}
