/**
 * Tipos de la base de datos.
 *
 * ARCHIVO GENERADO — no editar a mano.
 *
 * Regeneradores equivalentes:
 *   - `npm run db:types:pglite` — introspección vía PGlite, sin Docker
 *     (scripts/pglite/gen-types.mjs; este archivo).
 *   - `npm run db:types` — `supabase gen types typescript --local`
 *     (requiere `supabase start`); sobrescribe este archivo con la salida
 *     oficial del CLI.
 *
 * Subfase 1B.3: generado desde las migraciones de supabase/migrations/.
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      app_settings: {
        Row: {
          key: string;
          value: Json;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          key: string;
          value: Json;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          key?: string;
          value?: Json;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [
        {
          foreignKeyName: 'app_settings_updated_by_fkey';
          columns: ['updated_by'];
          referencedRelation: 'profiles';
          referencedColumns: ['id'];
        },
        ];
      };
      bookings: {
        Row: {
          id: string;
          booking_type: Database['public']['Enums']['booking_type'];
          beneficiary_profile_id: string;
          service_session_id: string | null;
          space_id: string | null;
          campaign_activity_id: string | null;
          starts_at: string | null;
          ends_at: string | null;
          status: Database['public']['Enums']['booking_status'];
          attendance: Database['public']['Enums']['attendance_status'];
          payment_status: Database['public']['Enums']['payment_status'];
          payment_amount_cop: number | null;
          user_plan_member_id: string | null;
          notes: string | null;
          cancellation_reason: string | null;
          reschedule_count: number;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          cancelled_by_profile_id: string | null;
          cancelled_at: string | null;
        };
        Insert: {
          id?: string;
          booking_type: Database['public']['Enums']['booking_type'];
          beneficiary_profile_id: string;
          service_session_id?: string | null;
          space_id?: string | null;
          campaign_activity_id?: string | null;
          starts_at?: string | null;
          ends_at?: string | null;
          status?: Database['public']['Enums']['booking_status'];
          attendance?: Database['public']['Enums']['attendance_status'];
          payment_status?: Database['public']['Enums']['payment_status'];
          payment_amount_cop?: number | null;
          user_plan_member_id?: string | null;
          notes?: string | null;
          cancellation_reason?: string | null;
          reschedule_count?: number;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          cancelled_by_profile_id?: string | null;
          cancelled_at?: string | null;
        };
        Update: {
          id?: string;
          booking_type?: Database['public']['Enums']['booking_type'];
          beneficiary_profile_id?: string;
          service_session_id?: string | null;
          space_id?: string | null;
          campaign_activity_id?: string | null;
          starts_at?: string | null;
          ends_at?: string | null;
          status?: Database['public']['Enums']['booking_status'];
          attendance?: Database['public']['Enums']['attendance_status'];
          payment_status?: Database['public']['Enums']['payment_status'];
          payment_amount_cop?: number | null;
          user_plan_member_id?: string | null;
          notes?: string | null;
          cancellation_reason?: string | null;
          reschedule_count?: number;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          cancelled_by_profile_id?: string | null;
          cancelled_at?: string | null;
        };
        Relationships: [
        {
          foreignKeyName: 'bookings_beneficiary_profile_id_fkey';
          columns: ['beneficiary_profile_id'];
          referencedRelation: 'profiles';
          referencedColumns: ['id'];
        },
        {
          foreignKeyName: 'bookings_campaign_activity_id_fkey';
          columns: ['campaign_activity_id'];
          referencedRelation: 'campaign_activities';
          referencedColumns: ['id'];
        },
        {
          foreignKeyName: 'bookings_cancelled_by_profile_id_fkey';
          columns: ['cancelled_by_profile_id'];
          referencedRelation: 'profiles';
          referencedColumns: ['id'];
        },
        {
          foreignKeyName: 'bookings_created_by_fkey';
          columns: ['created_by'];
          referencedRelation: 'profiles';
          referencedColumns: ['id'];
        },
        {
          foreignKeyName: 'bookings_service_session_id_fkey';
          columns: ['service_session_id'];
          referencedRelation: 'service_sessions';
          referencedColumns: ['id'];
        },
        {
          foreignKeyName: 'bookings_space_id_fkey';
          columns: ['space_id'];
          referencedRelation: 'spaces';
          referencedColumns: ['id'];
        },
        {
          foreignKeyName: 'bookings_user_plan_member_id_fkey';
          columns: ['user_plan_member_id'];
          referencedRelation: 'user_plan_members';
          referencedColumns: ['id'];
        },
        ];
      };
      campaign_activities: {
        Row: {
          id: string;
          campaign_id: string;
          title: string;
          description: string | null;
          service_id: string | null;
          space_id: string | null;
          location_text: string | null;
          starts_at: string;
          ends_at: string;
          capacity: number | null;
          status: Database['public']['Enums']['activity_status'];
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          campaign_id: string;
          title: string;
          description?: string | null;
          service_id?: string | null;
          space_id?: string | null;
          location_text?: string | null;
          starts_at: string;
          ends_at: string;
          capacity?: number | null;
          status?: Database['public']['Enums']['activity_status'];
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          campaign_id?: string;
          title?: string;
          description?: string | null;
          service_id?: string | null;
          space_id?: string | null;
          location_text?: string | null;
          starts_at?: string;
          ends_at?: string;
          capacity?: number | null;
          status?: Database['public']['Enums']['activity_status'];
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
        {
          foreignKeyName: 'campaign_activities_campaign_id_fkey';
          columns: ['campaign_id'];
          referencedRelation: 'corporate_campaigns';
          referencedColumns: ['id'];
        },
        {
          foreignKeyName: 'campaign_activities_service_id_fkey';
          columns: ['service_id'];
          referencedRelation: 'services';
          referencedColumns: ['id'];
        },
        {
          foreignKeyName: 'campaign_activities_space_id_fkey';
          columns: ['space_id'];
          referencedRelation: 'spaces';
          referencedColumns: ['id'];
        },
        ];
      };
      corporate_campaigns: {
        Row: {
          id: string;
          corporate_profile_id: string;
          name: string;
          description: string | null;
          status: Database['public']['Enums']['campaign_status'];
          starts_on: string;
          ends_on: string;
          budget_cop: number | null;
          space_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          corporate_profile_id: string;
          name: string;
          description?: string | null;
          status?: Database['public']['Enums']['campaign_status'];
          starts_on: string;
          ends_on: string;
          budget_cop?: number | null;
          space_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          corporate_profile_id?: string;
          name?: string;
          description?: string | null;
          status?: Database['public']['Enums']['campaign_status'];
          starts_on?: string;
          ends_on?: string;
          budget_cop?: number | null;
          space_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
        {
          foreignKeyName: 'corporate_campaigns_corporate_profile_id_fkey';
          columns: ['corporate_profile_id'];
          referencedRelation: 'profiles';
          referencedColumns: ['id'];
        },
        {
          foreignKeyName: 'corporate_campaigns_space_id_fkey';
          columns: ['space_id'];
          referencedRelation: 'spaces';
          referencedColumns: ['id'];
        },
        ];
      };
      guardian_relations: {
        Row: {
          id: string;
          guardian_id: string;
          member_id: string;
          relationship: Database['public']['Enums']['guardian_relationship'];
          can_book: boolean;
          is_payer: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          guardian_id: string;
          member_id: string;
          relationship?: Database['public']['Enums']['guardian_relationship'];
          can_book?: boolean;
          is_payer?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          guardian_id?: string;
          member_id?: string;
          relationship?: Database['public']['Enums']['guardian_relationship'];
          can_book?: boolean;
          is_payer?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
        {
          foreignKeyName: 'guardian_relations_guardian_id_fkey';
          columns: ['guardian_id'];
          referencedRelation: 'profiles';
          referencedColumns: ['id'];
        },
        {
          foreignKeyName: 'guardian_relations_member_id_fkey';
          columns: ['member_id'];
          referencedRelation: 'profiles';
          referencedColumns: ['id'];
        },
        ];
      };
      plans: {
        Row: {
          id: string;
          name: string;
          description: string | null;
          scope: Database['public']['Enums']['plan_scope'];
          sessions_included: number;
          validity_days: number;
          price_cop: number;
          service_id: string | null;
          max_members: number;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          description?: string | null;
          scope?: Database['public']['Enums']['plan_scope'];
          sessions_included: number;
          validity_days: number;
          price_cop?: number;
          service_id?: string | null;
          max_members?: number;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          description?: string | null;
          scope?: Database['public']['Enums']['plan_scope'];
          sessions_included?: number;
          validity_days?: number;
          price_cop?: number;
          service_id?: string | null;
          max_members?: number;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
        {
          foreignKeyName: 'plans_service_id_fkey';
          columns: ['service_id'];
          referencedRelation: 'services';
          referencedColumns: ['id'];
        },
        ];
      };
      profiles: {
        Row: {
          id: string;
          auth_user_id: string | null;
          role: Database['public']['Enums']['user_role'];
          categories: Database['public']['Enums']['user_category'][];
          account_status: Database['public']['Enums']['account_status'];
          first_name: string;
          last_name: string;
          email: string | null;
          phone: string | null;
          document_type: Database['public']['Enums']['document_type'] | null;
          document_number: string | null;
          birth_date: string | null;
          organization_name: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          auth_user_id?: string | null;
          role?: Database['public']['Enums']['user_role'];
          categories?: Database['public']['Enums']['user_category'][];
          account_status?: Database['public']['Enums']['account_status'];
          first_name: string;
          last_name: string;
          email?: string | null;
          phone?: string | null;
          document_type?: Database['public']['Enums']['document_type'] | null;
          document_number?: string | null;
          birth_date?: string | null;
          organization_name?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          auth_user_id?: string | null;
          role?: Database['public']['Enums']['user_role'];
          categories?: Database['public']['Enums']['user_category'][];
          account_status?: Database['public']['Enums']['account_status'];
          first_name?: string;
          last_name?: string;
          email?: string | null;
          phone?: string | null;
          document_type?: Database['public']['Enums']['document_type'] | null;
          document_number?: string | null;
          birth_date?: string | null;
          organization_name?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      service_sessions: {
        Row: {
          id: string;
          service_id: string;
          starts_at: string;
          ends_at: string;
          capacity_override: number | null;
          space_id: string | null;
          status: Database['public']['Enums']['session_status'];
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          service_id: string;
          starts_at: string;
          ends_at: string;
          capacity_override?: number | null;
          space_id?: string | null;
          status?: Database['public']['Enums']['session_status'];
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          service_id?: string;
          starts_at?: string;
          ends_at?: string;
          capacity_override?: number | null;
          space_id?: string | null;
          status?: Database['public']['Enums']['session_status'];
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
        {
          foreignKeyName: 'service_sessions_service_id_fkey';
          columns: ['service_id'];
          referencedRelation: 'services';
          referencedColumns: ['id'];
        },
        {
          foreignKeyName: 'service_sessions_space_id_fkey';
          columns: ['space_id'];
          referencedRelation: 'spaces';
          referencedColumns: ['id'];
        },
        ];
      };
      services: {
        Row: {
          id: string;
          slug: string;
          title: string;
          summary: string | null;
          description: string | null;
          kind: Database['public']['Enums']['service_kind'];
          status: Database['public']['Enums']['service_status'];
          duration_minutes: number | null;
          capacity: number | null;
          price_cop: number;
          plan_eligible: boolean;
          host_profile_id: string | null;
          location_space_id: string | null;
          tags: string[];
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          title: string;
          summary?: string | null;
          description?: string | null;
          kind?: Database['public']['Enums']['service_kind'];
          status?: Database['public']['Enums']['service_status'];
          duration_minutes?: number | null;
          capacity?: number | null;
          price_cop?: number;
          plan_eligible?: boolean;
          host_profile_id?: string | null;
          location_space_id?: string | null;
          tags?: string[];
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          title?: string;
          summary?: string | null;
          description?: string | null;
          kind?: Database['public']['Enums']['service_kind'];
          status?: Database['public']['Enums']['service_status'];
          duration_minutes?: number | null;
          capacity?: number | null;
          price_cop?: number;
          plan_eligible?: boolean;
          host_profile_id?: string | null;
          location_space_id?: string | null;
          tags?: string[];
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
        {
          foreignKeyName: 'services_host_profile_id_fkey';
          columns: ['host_profile_id'];
          referencedRelation: 'profiles';
          referencedColumns: ['id'];
        },
        {
          foreignKeyName: 'services_location_space_id_fkey';
          columns: ['location_space_id'];
          referencedRelation: 'spaces';
          referencedColumns: ['id'];
        },
        ];
      };
      spaces: {
        Row: {
          id: string;
          slug: string;
          name: string;
          kind: Database['public']['Enums']['space_kind'];
          status: Database['public']['Enums']['space_status'];
          description: string | null;
          capacity: number | null;
          price_per_hour_cop: number | null;
          price_per_day_cop: number | null;
          min_booking_minutes: number;
          amenities: string[];
          is_public: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          name: string;
          kind: Database['public']['Enums']['space_kind'];
          status?: Database['public']['Enums']['space_status'];
          description?: string | null;
          capacity?: number | null;
          price_per_hour_cop?: number | null;
          price_per_day_cop?: number | null;
          min_booking_minutes?: number;
          amenities?: string[];
          is_public?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          name?: string;
          kind?: Database['public']['Enums']['space_kind'];
          status?: Database['public']['Enums']['space_status'];
          description?: string | null;
          capacity?: number | null;
          price_per_hour_cop?: number | null;
          price_per_day_cop?: number | null;
          min_booking_minutes?: number;
          amenities?: string[];
          is_public?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_intents: {
        Row: {
          id: string;
          profile_id: string;
          category: Database['public']['Enums']['user_category'] | null;
          service_id: string | null;
          service_slug: string | null;
          notes: string | null;
          source: Database['public']['Enums']['intent_source'];
          status: Database['public']['Enums']['intent_status'];
          admin_notes: string | null;
          assigned_user_plan_id: string | null;
          reviewed_by: string | null;
          reviewed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          profile_id: string;
          category?: Database['public']['Enums']['user_category'] | null;
          service_id?: string | null;
          service_slug?: string | null;
          notes?: string | null;
          source?: Database['public']['Enums']['intent_source'];
          status?: Database['public']['Enums']['intent_status'];
          admin_notes?: string | null;
          assigned_user_plan_id?: string | null;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          profile_id?: string;
          category?: Database['public']['Enums']['user_category'] | null;
          service_id?: string | null;
          service_slug?: string | null;
          notes?: string | null;
          source?: Database['public']['Enums']['intent_source'];
          status?: Database['public']['Enums']['intent_status'];
          admin_notes?: string | null;
          assigned_user_plan_id?: string | null;
          reviewed_by?: string | null;
          reviewed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
        {
          foreignKeyName: 'user_intents_assigned_user_plan_id_fkey';
          columns: ['assigned_user_plan_id'];
          referencedRelation: 'user_plans';
          referencedColumns: ['id'];
        },
        {
          foreignKeyName: 'user_intents_profile_id_fkey';
          columns: ['profile_id'];
          referencedRelation: 'profiles';
          referencedColumns: ['id'];
        },
        {
          foreignKeyName: 'user_intents_reviewed_by_fkey';
          columns: ['reviewed_by'];
          referencedRelation: 'profiles';
          referencedColumns: ['id'];
        },
        {
          foreignKeyName: 'user_intents_service_id_fkey';
          columns: ['service_id'];
          referencedRelation: 'services';
          referencedColumns: ['id'];
        },
        ];
      };
      user_plan_members: {
        Row: {
          id: string;
          user_plan_id: string;
          member_id: string;
          added_at: string;
        };
        Insert: {
          id?: string;
          user_plan_id: string;
          member_id: string;
          added_at?: string;
        };
        Update: {
          id?: string;
          user_plan_id?: string;
          member_id?: string;
          added_at?: string;
        };
        Relationships: [
        {
          foreignKeyName: 'user_plan_members_member_id_fkey';
          columns: ['member_id'];
          referencedRelation: 'profiles';
          referencedColumns: ['id'];
        },
        {
          foreignKeyName: 'user_plan_members_user_plan_id_fkey';
          columns: ['user_plan_id'];
          referencedRelation: 'user_plans';
          referencedColumns: ['id'];
        },
        ];
      };
      user_plans: {
        Row: {
          id: string;
          plan_id: string;
          holder_profile_id: string;
          sessions_included: number;
          price_cop: number;
          starts_on: string;
          expires_on: string;
          status: Database['public']['Enums']['plan_assignment_status'];
          assigned_by: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          plan_id: string;
          holder_profile_id: string;
          sessions_included: number;
          price_cop?: number;
          starts_on?: string;
          expires_on: string;
          status?: Database['public']['Enums']['plan_assignment_status'];
          assigned_by?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          plan_id?: string;
          holder_profile_id?: string;
          sessions_included?: number;
          price_cop?: number;
          starts_on?: string;
          expires_on?: string;
          status?: Database['public']['Enums']['plan_assignment_status'];
          assigned_by?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
        {
          foreignKeyName: 'user_plans_assigned_by_fkey';
          columns: ['assigned_by'];
          referencedRelation: 'profiles';
          referencedColumns: ['id'];
        },
        {
          foreignKeyName: 'user_plans_holder_profile_id_fkey';
          columns: ['holder_profile_id'];
          referencedRelation: 'profiles';
          referencedColumns: ['id'];
        },
        {
          foreignKeyName: 'user_plans_plan_id_fkey';
          columns: ['plan_id'];
          referencedRelation: 'plans';
          referencedColumns: ['id'];
        },
        ];
      };
    };
    Views: {
      v_agenda: {
        Row: {
          item_type: string | null;
          item_id: string | null;
          starts_at: string | null;
          ends_at: string | null;
          status: string | null;
          title: string | null;
          space_name: string | null;
          space_id: string | null;
          service_session_id: string | null;
          campaign_activity_id: string | null;
          booking_id: string | null;
        };
        Relationships: [];
      };
      v_booking_detail: {
        Row: {
          id: string | null;
          booking_type: Database['public']['Enums']['booking_type'] | null;
          status: Database['public']['Enums']['booking_status'] | null;
          attendance: Database['public']['Enums']['attendance_status'] | null;
          payment_status: Database['public']['Enums']['payment_status'] | null;
          payment_amount_cop: number | null;
          notes: string | null;
          cancellation_reason: string | null;
          reschedule_count: number | null;
          created_at: string | null;
          updated_at: string | null;
          beneficiary_id: string | null;
          beneficiary_name: string | null;
          beneficiary_email: string | null;
          service_id: string | null;
          service_title: string | null;
          service_session_id: string | null;
          session_starts_at: string | null;
          session_ends_at: string | null;
          campaign_activity_id: string | null;
          activity_title: string | null;
          activity_starts_at: string | null;
          activity_ends_at: string | null;
          campaign_id: string | null;
          campaign_name: string | null;
          space_id: string | null;
          space_name: string | null;
          starts_at: string | null;
          ends_at: string | null;
          user_plan_id: string | null;
          plan_name: string | null;
        };
        Relationships: [];
      };
      v_intent_detail: {
        Row: {
          id: string | null;
          profile_id: string | null;
          profile_name: string | null;
          profile_email: string | null;
          category: Database['public']['Enums']['user_category'] | null;
          service_id: string | null;
          service_title: string | null;
          service_slug: string | null;
          notes: string | null;
          source: Database['public']['Enums']['intent_source'] | null;
          status: Database['public']['Enums']['intent_status'] | null;
          admin_notes: string | null;
          assigned_user_plan_id: string | null;
          assigned_plan_name: string | null;
          reviewed_by: string | null;
          reviewed_by_name: string | null;
          reviewed_at: string | null;
          created_at: string | null;
          updated_at: string | null;
        };
        Relationships: [];
      };
      v_user_plan_usage: {
        Row: {
          id: string | null;
          plan_id: string | null;
          plan_name: string | null;
          scope: Database['public']['Enums']['plan_scope'] | null;
          holder_profile_id: string | null;
          holder_name: string | null;
          sessions_included: number | null;
          starts_on: string | null;
          expires_on: string | null;
          status: Database['public']['Enums']['plan_assignment_status'] | null;
          members_count: number | null;
          sessions_used: number | null;
          sessions_remaining: number | null;
          effective_status: string | null;
        };
        Relationships: [];
      };
    };
    Functions: {
    admin_assign_plan: {
      Args: {
        p_plan_id: string;
        p_holder_profile_id: string;
        p_member_ids?: string[];
        p_starts_on?: string;
        p_expires_on?: string | null;
        p_price_cop?: number | null;
        p_notes?: string | null;
      };
      Returns: string;
    }
    admin_cancel_service_session: {
      Args: {
        p_session_id: string;
        p_reason: string;
      };
      Returns: number;
    }
    admin_create_group_booking: {
      Args: {
        p_booking_type: Database['public']['Enums']['booking_type'];
        p_target_id: string;
        p_beneficiary_ids: string[];
        p_plan_member_ids?: string[] | null;
        p_payment_status?: Database['public']['Enums']['payment_status'];
        p_payment_amount_cop?: number | null;
        p_notes?: string | null;
      };
      Returns: string[];
    }
    admin_review_intent: {
      Args: {
        p_intent_id: string;
        p_status: Database['public']['Enums']['intent_status'];
        p_admin_notes?: string | null;
        p_assigned_user_plan_id?: string | null;
      };
      Returns: string;
    }
    ensure_profile: {
      Args: Record<string, never>;
      Returns: Database['public']['Tables']['profiles']['Row'];
    }
    portal_bookings: {
      Args: {
        p_scope?: string;
        p_limit?: number;
        p_offset?: number;
      };
      Returns: Array<{
  booking_id: string;
  booking_type: Database['public']['Enums']['booking_type'];
  status: Database['public']['Enums']['booking_status'];
  attendance: Database['public']['Enums']['attendance_status'];
  payment_status: Database['public']['Enums']['payment_status'];
  payment_amount_cop: number;
  beneficiary_profile_id: string;
  beneficiary_name: string;
  is_beneficiary: boolean;
  created_by_name: string;
  service_title: string;
  session_starts_at: string;
  session_ends_at: string;
  activity_title: string;
  activity_starts_at: string;
  activity_ends_at: string;
  space_name: string;
  starts_at: string;
  ends_at: string;
  plan_name: string;
  cancellation_reason: string;
  cancelled_at: string;
  created_at: string;
  }>;
    }
    portal_campaign_summary: {
      Args: Record<string, never>;
      Returns: Array<{
  campaign_id: string;
  campaign_name: string;
  campaign_status: Database['public']['Enums']['campaign_status'];
  campaign_starts_on: string;
  campaign_ends_on: string;
  campaign_description: string;
  activity_id: string;
  activity_title: string;
  activity_status: Database['public']['Enums']['activity_status'];
  activity_starts_at: string;
  activity_ends_at: string;
  location_name: string;
  service_title: string;
  }>;
    }
    portal_intents: {
      Args: Record<string, never>;
      Returns: Array<{
  intent_id: string;
  category: Database['public']['Enums']['user_category'];
  service_title: string;
  service_slug: string;
  notes: string;
  status: Database['public']['Enums']['intent_status'];
  source: Database['public']['Enums']['intent_source'];
  assigned_plan_name: string;
  reviewed_at: string;
  created_at: string;
  updated_at: string;
  }>;
    }
    portal_plan_options: {
      Args: {
        p_beneficiary_profile_id?: string | null;
        p_service_id?: string | null;
      };
      Returns: Array<{
  user_plan_member_id: string;
  user_plan_id: string;
  plan_name: string;
  scope: Database['public']['Enums']['plan_scope'];
  sessions_included: number;
  sessions_used: number;
  sessions_remaining: number;
  expires_on: string;
  }>;
    }
    portal_plan_summary: {
      Args: Record<string, never>;
      Returns: Array<{
  user_plan_id: string;
  plan_name: string;
  scope: Database['public']['Enums']['plan_scope'];
  holder_name: string;
  is_holder: boolean;
  sessions_included: number;
  sessions_used: number;
  sessions_remaining: number;
  starts_on: string;
  expires_on: string;
  plan_status: Database['public']['Enums']['plan_assignment_status'];
  effective_status: string;
  members_count: number;
  }>;
    }
    portal_session_availability: {
      Args: {
        p_from?: string;
        p_to?: string;
        p_service_id?: string | null;
      };
      Returns: Array<{
  service_session_id: string;
  service_id: string;
  service_title: string;
  service_kind: Database['public']['Enums']['service_kind'];
  starts_at: string;
  ends_at: string;
  space_name: string;
  capacity: number;
  booked_count: number;
  remaining: number;
  }>;
    }
    portal_space_busy_slots: {
      Args: {
        p_space_id: string;
        p_from: string;
        p_to: string;
      };
      Returns: Array<{
  source: string;
  starts_at: string;
  ends_at: string;
  }>;
    }
    user_book_service_session: {
      Args: {
        p_service_session_id: string;
        p_beneficiary_profile_id?: string | null;
        p_user_plan_member_id?: string | null;
      };
      Returns: Json;
    }
    user_book_space: {
      Args: {
        p_space_id: string;
        p_starts_at: string;
        p_ends_at: string;
        p_notes?: string | null;
      };
      Returns: Json;
    }
    user_cancel_booking: {
      Args: {
        p_booking_id: string;
        p_reason: string;
      };
      Returns: Json;
    }
    user_record_intent: {
      Args: {
        p_category?: Database['public']['Enums']['user_category'] | null;
        p_service_id?: string | null;
        p_service_slug?: string | null;
        p_notes?: string | null;
        p_source?: Database['public']['Enums']['intent_source'];
      };
      Returns: string;
    }
    user_register_dependent: {
      Args: {
        p_first_name: string;
        p_last_name: string;
        p_relationship: Database['public']['Enums']['guardian_relationship'];
        p_email?: string | null;
        p_phone?: string | null;
        p_document_type?: Database['public']['Enums']['document_type'] | null;
        p_document_number?: string | null;
        p_birth_date?: string | null;
        p_notes?: string | null;
      };
      Returns: Json;
    }
    };
    Enums: {
      account_status: 'unclaimed' | 'active' | 'suspended';
      activity_status: 'scheduled' | 'completed' | 'cancelled';
      attendance_status: 'pending' | 'attended' | 'late' | 'absent' | 'excused' | 'not_applicable';
      booking_status: 'pending' | 'confirmed' | 'cancelled' | 'completed' | 'no_show';
      booking_type: 'service_session' | 'space' | 'campaign_activity';
      campaign_status: 'draft' | 'active' | 'completed' | 'cancelled';
      document_type: 'CC' | 'CE' | 'PA' | 'TI' | 'NIT' | 'PPT' | 'other';
      guardian_relationship: 'parent' | 'legal_guardian' | 'caregiver' | 'relative' | 'payer' | 'other';
      intent_source: 'login' | 'portal' | 'admin';
      intent_status: 'new' | 'reviewing' | 'plan_assigned' | 'closed' | 'withdrawn';
      payment_status: 'unpaid' | 'partial' | 'paid' | 'covered_by_plan' | 'refunded' | 'waived';
      plan_assignment_status: 'active' | 'cancelled';
      plan_scope: 'individual' | 'group';
      service_kind: 'experience' | 'program' | 'service';
      service_status: 'draft' | 'published' | 'archived';
      session_status: 'scheduled' | 'completed' | 'cancelled';
      space_kind: 'consulting_room' | 'terrace' | 'event_space' | 'other';
      space_status: 'available' | 'maintenance' | 'inactive';
      user_category: 'member' | 'host_partner' | 'corporate_client';
      user_role: 'admin' | 'user';
    };
    CompositeTypes: Record<string, never>;
  };
};
