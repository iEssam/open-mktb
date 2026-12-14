export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Profile = {
  active: boolean;
  avatar: Json;
  bio: string;
  capacity: number;
  cover: string;
  created_at: string;
  email: string;
  full_name: string;
  id: string;
  is_admin: boolean;
  is_super_admin: boolean;
  last_seen_at: string | null;
  locale: "ar" | "en";
  onboarded: boolean;
  title: string;
  work_status: string;
};

type Invitation = {
  workspace_id: string;
  accepted_at: string | null;
  created_at: string;
  email: string;
  expires_at: string;
  grant_admin: boolean;
  id: string;
  invited_by: string | null;
  kind: string;
  projects: Json;
  status: string;
};

export type WorkspaceRow = { id: string; name: string; created_by: string | null; created_at: string; is_default: boolean; revision: number };
export type WorkspaceMemberRow = { workspace_id: string; user_id: string; role: "owner" | "admin" | "member"; status: "active" | "removed"; title: string; capacity: number; work_status: string; work_schedule: Json | null; status_override: string | null; status_override_until: string | null; created_at: string };


export type Database = {
  public: {
    Tables: {
      workspaces: { Row: WorkspaceRow; Insert: Partial<WorkspaceRow> & { name: string }; Update: Partial<WorkspaceRow>; Relationships: [] };
      workspace_members: { Row: WorkspaceMemberRow; Insert: Partial<WorkspaceMemberRow> & { workspace_id: string; user_id: string }; Update: Partial<WorkspaceMemberRow>; Relationships: [] };
      profiles: { Row: Profile; Insert: Partial<Profile> & { id: string; email: string }; Update: Partial<Profile>; Relationships: [] };
      invitations: { Row: Invitation; Insert: Partial<Invitation> & { email: string }; Update: Partial<Invitation>; Relationships: [] };
    };
    Views: { [_ in never]: never };
    Functions: {
      create_workspace: { Args: { workspace_name: string; default_places?: string[] | null }; Returns: string };
      rename_workspace: { Args: { w: string; workspace_name: string }; Returns: undefined };
      manage_workspace_member: { Args: { w: string; target: string; new_role?: string | null; remove_member?: boolean }; Returns: undefined };
      create_workspace_invitation: { Args: { w: string; invite_email: string; invite_role?: string }; Returns: Json };
      list_workspace_invitations: { Args: { w: string }; Returns: Json };
      revoke_workspace_invitation: { Args: { w: string; invitation_id: string }; Returns: undefined };
      accept_workspace_invitation: { Args: { token: string }; Returns: string };
      accept_legacy_workspace_invitation: { Args: Record<string, never>; Returns: string | null };
      commit_workspace_records: { Args: { operation_id: string; w: string; steps: Json }; Returns: Json };
      commit_project_transition: { Args: { operation_id: string; payload: Json }; Returns: Json };
      commit_plain_project: { Args: { operation_id: string; payload: Json }; Returns: Json };
      reject_device_request: { Args: { p_device: string }; Returns: string };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};

export type ProfileRow = Profile;
export type InvitationRow = Invitation;
