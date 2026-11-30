import type { SourceFileInput } from "@/lib/types";
import { CODELENS_CORE_FILES, CODELENS_CORE_META } from "./codelensCore";
import { NEXUS_COMMERCE_FILES, NEXUS_COMMERCE_META } from "./nexusCommerce";

export interface SampleRepository {
  id: string;
  name: string;
  description: string;
  files: SourceFileInput[];
}

function toFiles(map: Record<string, string>): SourceFileInput[] {
  return Object.entries(map).map(([path, content]) => ({ path, content }));
}

export const SAMPLE_REPOSITORIES: SampleRepository[] = [
  {
    ...CODELENS_CORE_META,
    files: toFiles(CODELENS_CORE_FILES),
  },
  {
    ...NEXUS_COMMERCE_META,
    files: toFiles(NEXUS_COMMERCE_FILES),
  },
];

export function getSampleRepository(id: string): SampleRepository | undefined {
  return SAMPLE_REPOSITORIES.find((repository) => repository.id === id);
}
