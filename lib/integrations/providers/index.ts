import { githubAdapter } from "./github";
import { gitlabAdapter } from "./gitlab";
import type { ProviderAdapter } from "../core/types";

const adapters: Record<string, ProviderAdapter> = { gitlab: gitlabAdapter, github: githubAdapter };
export const providerAdapter = (provider: string): ProviderAdapter | null => adapters[provider] ?? null;
