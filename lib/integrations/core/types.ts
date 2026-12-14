export type IntegrationProvider = "gitlab" | "github";
export type AuthenticationMode = "signing" | "secret";
export type ExternalKind = "merge_request" | "pipeline" | "deployment";
export interface IntegrationConnection {
  id: string; project_id: string; workspace_id: string; provider: IntegrationProvider;
  base_url: string; repository_id: string; repository_path: string;
  auth_mode: AuthenticationMode; credential_version: number; configured: boolean; enabled: boolean;
  auto_review: boolean; auto_done: boolean; last_received_at: string | null; last_outcome: string | null;
}
export interface CodeEvent {
  kind: ExternalKind | "branch";
  externalId: string;
  occurredAt: string;
  url: string;
  state: string;
  taskKeys: string[];
  closingKeys: string[];
  titleKeys: string[];
  subtaskKey?: string;
  pushed: boolean;
  sha: string | null;
  relatedMergeRequestId: string | null;
  review: "waiting" | "approved" | "changes" | null;
  environment: "staging" | "production" | null;
}
export interface IntegrationItem {
  id: string; connection_id: string; project_id: string; kind: ExternalKind; external_id: string;
  subtask_id?: string | null;
  url: string; state: string; review: CodeEvent["review"]; environment: CodeEvent["environment"];
  occurred_at: string;
}
export interface ProviderAdapter {
  verify(headers: Headers, body: string, secret: string, mode: AuthenticationMode, now?: number): boolean;
  deliveryId(headers: Headers, body: string): string;
  normalize(payload: unknown, connection: IntegrationConnection, receivedAt: string, headers?: Headers): CodeEvent | null;
}
