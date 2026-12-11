export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "17.1";
  };
  public: {
    Tables: {
      audit_log: {
        Row: {
          action: string;
          actor_id: string | null;
          created_at: string;
          entity: string;
          entity_id: string | null;
          id: number;
          metadata: Json;
          tenant_id: string;
        };
        Insert: {
          action: string;
          actor_id?: string | null;
          created_at?: string;
          entity: string;
          entity_id?: string | null;
          id?: never;
          metadata?: Json;
          tenant_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          created_at?: string;
          entity?: string;
          entity_id?: string | null;
          id?: never;
          metadata?: Json;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "audit_log_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "audit_log_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      categories: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          kind: string;
          name: string;
          tenant_id: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind: string;
          name: string;
          tenant_id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          kind?: string;
          name?: string;
          tenant_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "categories_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "categories_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      invites: {
        Row: {
          accepted_at: string | null;
          created_at: string;
          email: string;
          expires_at: string;
          id: string;
          invited_by: string;
          role: string;
          status: string;
          tenant_id: string;
        };
        Insert: {
          accepted_at?: string | null;
          created_at?: string;
          email: string;
          expires_at?: string;
          id?: string;
          invited_by?: string;
          role: string;
          status?: string;
          tenant_id: string;
        };
        Update: {
          accepted_at?: string | null;
          created_at?: string;
          email?: string;
          expires_at?: string;
          id?: string;
          invited_by?: string;
          role?: string;
          status?: string;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "invites_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "invites_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      memberships: {
        Row: {
          created_at: string;
          id: string;
          role: string;
          tenant_id: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          role: string;
          tenant_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          role?: string;
          tenant_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "memberships_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "memberships_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          created_at: string;
          display_name: string;
          email: string;
          id: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          display_name: string;
          email: string;
          id: string;
          updated_at?: string;
        };
        Update: {
          display_name?: string;
          email?: string;
          id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      subscriptions: {
        Row: {
          created_at: string;
          plan: string;
          status: string;
          tenant_id: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          plan?: string;
          status?: string;
          tenant_id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          plan?: string;
          status?: string;
          tenant_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "subscriptions_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: true;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      tenants: {
        Row: {
          created_at: string;
          created_by: string;
          id: string;
          name: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          created_by: string;
          id?: string;
          name: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string;
          id?: string;
          name?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tenants_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      usage_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          id: number;
          metadata: Json;
          name: string;
          quantity: number;
          tenant_id: string;
        };
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          id?: never;
          metadata?: Json;
          name: string;
          quantity?: number;
          tenant_id: string;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          id?: never;
          metadata?: Json;
          name?: string;
          quantity?: number;
          tenant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "usage_events_actor_id_fkey";
            columns: ["actor_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "usage_events_tenant_id_fkey";
            columns: ["tenant_id"];
            isOneToOne: false;
            referencedRelation: "tenants";
            referencedColumns: ["id"];
          },
        ];
      };
      budgets: {
        Row: {
          created_at: string;
          created_by: string | null;
          currency: string;
          id: string;
          name: string;
          period_end: string;
          period_start: string;
          tenant_id: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          id?: string;
          name: string;
          period_end: string;
          period_start: string;
          tenant_id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          id?: string;
          name?: string;
          period_end?: string;
          period_start?: string;
          tenant_id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      budget_lines: {
        Row: {
          amount_cents: number;
          budget_id: string;
          category: string;
          created_at: string;
          id: string;
          locked: boolean;
          tenant_id: string;
          updated_at: string;
        };
        Insert: {
          amount_cents: number;
          budget_id: string;
          category: string;
          created_at?: string;
          id?: string;
          locked?: boolean;
          tenant_id: string;
          updated_at?: string;
        };
        Update: {
          amount_cents?: number;
          budget_id?: string;
          category?: string;
          created_at?: string;
          id?: string;
          locked?: boolean;
          tenant_id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      category_memory: {
        Row: {
          category: string;
          created_at: string;
          description: string;
          embedding: string | null;
          id: string;
          tenant_id: string;
          updated_at: string;
        };
        Insert: {
          category: string;
          created_at?: string;
          description: string;
          embedding?: string | null;
          id?: string;
          tenant_id: string;
          updated_at?: string;
        };
        Update: {
          category?: string;
          created_at?: string;
          description?: string;
          embedding?: string | null;
          id?: string;
          tenant_id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      transactions: {
        Row: {
          amount_cents: number;
          category: string | null;
          category_source: string | null;
          created_at: string;
          created_by: string | null;
          currency: string;
          dedupe_hash: string;
          description: string;
          id: string;
          occurred_on: string;
          tenant_id: string;
        };
        Insert: {
          amount_cents: number;
          category?: string | null;
          category_source?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          dedupe_hash: string;
          description: string;
          id?: string;
          occurred_on: string;
          tenant_id: string;
        };
        Update: {
          amount_cents?: number;
          category?: string | null;
          category_source?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string;
          dedupe_hash?: string;
          description?: string;
          id?: string;
          occurred_on?: string;
          tenant_id?: string;
        };
        Relationships: [];
      };
      agent_runs: {
        Row: {
          created_at: string;
          id: string;
          input_tokens: number;
          kind: string;
          output_tokens: number;
          summary: string;
          tenant_id: string;
          user_id: string | null;
        };
        Insert: {
          created_at?: string;
          id?: string;
          input_tokens?: number;
          kind: string;
          output_tokens?: number;
          summary?: string;
          tenant_id: string;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          id?: string;
          input_tokens?: number;
          kind?: string;
          output_tokens?: number;
          summary?: string;
          tenant_id?: string;
          user_id?: string | null;
        };
        Relationships: [];
      };
      agent_messages: {
        Row: { content: string; created_at: string; id: string; role: string; run_id: string; tenant_id: string };
        Insert: { content: string; created_at?: string; id?: string; role: string; run_id: string; tenant_id: string };
        Update: { content?: string; created_at?: string; id?: string; role?: string; run_id?: string; tenant_id?: string };
        Relationships: [];
      };
      action_proposals: {
        Row: {
          amount_cents: number;
          budget_id: string;
          created_at: string;
          from_after: number;
          from_before: number;
          from_category: string;
          id: string;
          reason: string;
          status: string;
          tenant_id: string;
          to_after: number;
          to_before: number;
          to_category: string;
        };
        Insert: {
          amount_cents: number;
          budget_id: string;
          created_at?: string;
          from_after: number;
          from_before: number;
          from_category: string;
          id?: string;
          reason: string;
          status?: string;
          tenant_id: string;
          to_after: number;
          to_before: number;
          to_category: string;
        };
        Update: {
          amount_cents?: number;
          budget_id?: string;
          status?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      accept_invite: { Args: { invite_id: string }; Returns: string };
      create_tenant: { Args: { tenant_name: string }; Returns: string };
      revoke_invite: { Args: { invite_id: string }; Returns: undefined };
      match_category_memory: {
        Args: { _embedding: string; _limit: number; _tenant: string };
        Returns: { category: string; description: string; distance: number }[];
      };
      record_agent_audit: {
        Args: {
          p_action: string;
          p_entity: string;
          p_entity_id: string;
          p_metadata: Json;
          p_tenant: string;
        };
        Returns: undefined;
      };
      record_audit: {
        Args: {
          p_action: string;
          p_entity: string;
          p_entity_id: string;
          p_metadata: Json;
          p_tenant: string;
        };
        Returns: undefined;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
