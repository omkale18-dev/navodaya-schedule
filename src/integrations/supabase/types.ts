export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5";
  };
  public: {
    Tables: {
      academic_years: {
        Row: {
          created_date: string;
          generated_date: string | null;
          id: string;
          is_active: boolean;
          year_label: string;
        };
        Insert: {
          created_date?: string;
          generated_date?: string | null;
          id?: string;
          is_active?: boolean;
          year_label: string;
        };
        Update: {
          created_date?: string;
          generated_date?: string | null;
          id?: string;
          is_active?: boolean;
          year_label?: string;
        };
        Relationships: [];
      };
      class_subjects: {
        Row: {
          allocations?: Json;
          class_id: string;
          id: string;
          parallel_teacher_id: string | null;
          periods_per_week: number;
          subject_id: string;
          teacher_id: string | null;
        };
        Insert: {
          allocations?: Json;
          class_id: string;
          id?: string;
          parallel_teacher_id?: string | null;
          periods_per_week?: number;
          subject_id: string;
          teacher_id?: string | null;
        };
        Update: {
          class_id?: string;
          id?: string;
          parallel_teacher_id?: string | null;
          periods_per_week?: number;
          subject_id?: string;
          teacher_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "class_subjects_class_id_fkey";
            columns: ["class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "class_subjects_parallel_teacher_id_fkey";
            columns: ["parallel_teacher_id"];
            isOneToOne: false;
            referencedRelation: "teachers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "class_subjects_subject_id_fkey";
            columns: ["subject_id"];
            isOneToOne: false;
            referencedRelation: "subjects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "class_subjects_teacher_id_fkey";
            columns: ["teacher_id"];
            isOneToOne: false;
            referencedRelation: "teachers";
            referencedColumns: ["id"];
          },
        ];
      };
      classes: {
        Row: {
          is_active: boolean;
          class_teacher_id: string | null;
          associate_teacher_id: string | null;
          display_order: number;
          group_type: Database["public"]["Enums"]["class_group"];
          id: string;
          name: string;
          stream: string;
        };
        Insert: {
          is_active?: boolean;
          class_teacher_id?: string | null;
          associate_teacher_id?: string | null;
          display_order?: number;
          group_type: Database["public"]["Enums"]["class_group"];
          id?: string;
          name: string;
          stream?: string;
        };
        Update: {
          is_active?: boolean;
          class_teacher_id?: string | null;
          associate_teacher_id?: string | null;
          display_order?: number;
          group_type?: Database["public"]["Enums"]["class_group"];
          id?: string;
          name?: string;
          stream?: string;
        };
        Relationships: [
          {
            foreignKeyName: "classes_class_teacher_id_fkey";
            columns: ["class_teacher_id"];
            isOneToOne: false;
            referencedRelation: "teachers";
            referencedColumns: ["id"];
          },
        ];
      };
      subjects: {
        Row: {
          is_active: boolean;
          applicable_groups: string[];
          id: string;
          is_parallel: boolean;
          name: string;
          parallel_partner_id: string | null;
          subject_type: Database["public"]["Enums"]["subject_type"];
        };
        Insert: {
          is_active?: boolean;
          applicable_groups?: string[];
          id?: string;
          is_parallel?: boolean;
          name: string;
          parallel_partner_id?: string | null;
          subject_type?: Database["public"]["Enums"]["subject_type"];
        };
        Update: {
          is_active?: boolean;
          applicable_groups?: string[];
          id?: string;
          is_parallel?: boolean;
          name?: string;
          parallel_partner_id?: string | null;
          subject_type?: Database["public"]["Enums"]["subject_type"];
        };
        Relationships: [
          {
            foreignKeyName: "subjects_parallel_partner_id_fkey";
            columns: ["parallel_partner_id"];
            isOneToOne: false;
            referencedRelation: "subjects";
            referencedColumns: ["id"];
          },
        ];
      };
      teachers: {
        Row: {
          category: Database["public"]["Enums"]["teacher_category"];
          code: string;
          created_at: string;
          designation: string;
          full_name: string;
          id: string;
          is_active: boolean;
          max_evening: number;
          max_main_periods: number;
          max_remedial: number;
          notes: string | null;
          serial_no: number | null;
          subject: string;
        };
        Insert: {
          category?: Database["public"]["Enums"]["teacher_category"];
          code: string;
          created_at?: string;
          designation: string;
          full_name: string;
          id?: string;
          is_active?: boolean;
          max_evening?: number;
          max_main_periods?: number;
          max_remedial?: number;
          notes?: string | null;
          serial_no?: number | null;
          subject: string;
        };
        Update: {
          category?: Database["public"]["Enums"]["teacher_category"];
          code?: string;
          created_at?: string;
          designation?: string;
          full_name?: string;
          id?: string;
          is_active?: boolean;
          max_evening?: number;
          max_main_periods?: number;
          max_remedial?: number;
          notes?: string | null;
          serial_no?: number | null;
          subject?: string;
        };
        Relationships: [];
      };
      timetable_slots: {
        Row: {
          academic_year_id: string;
          class_id: string | null;
          created_at: string;
          day: Database["public"]["Enums"]["day_of_week"];
          id: string;
          is_break: boolean;
          notes: string | null;
          parallel_teacher_id: string | null;
          period_number: number;
          slot_type: Database["public"]["Enums"]["slot_kind"];
          subject_id: string | null;
          teacher_id: string | null;
        };
        Insert: {
          academic_year_id: string;
          class_id?: string | null;
          created_at?: string;
          day: Database["public"]["Enums"]["day_of_week"];
          id?: string;
          is_break?: boolean;
          notes?: string | null;
          parallel_teacher_id?: string | null;
          period_number: number;
          slot_type?: Database["public"]["Enums"]["slot_kind"];
          subject_id?: string | null;
          teacher_id?: string | null;
        };
        Update: {
          academic_year_id?: string;
          class_id?: string | null;
          created_at?: string;
          day?: Database["public"]["Enums"]["day_of_week"];
          id?: string;
          is_break?: boolean;
          notes?: string | null;
          parallel_teacher_id?: string | null;
          period_number?: number;
          slot_type?: Database["public"]["Enums"]["slot_kind"];
          subject_id?: string | null;
          teacher_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "timetable_slots_academic_year_id_fkey";
            columns: ["academic_year_id"];
            isOneToOne: false;
            referencedRelation: "academic_years";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "timetable_slots_class_id_fkey";
            columns: ["class_id"];
            isOneToOne: false;
            referencedRelation: "classes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "timetable_slots_parallel_teacher_id_fkey";
            columns: ["parallel_teacher_id"];
            isOneToOne: false;
            referencedRelation: "teachers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "timetable_slots_subject_id_fkey";
            columns: ["subject_id"];
            isOneToOne: false;
            referencedRelation: "subjects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "timetable_slots_teacher_id_fkey";
            columns: ["teacher_id"];
            isOneToOne: false;
            referencedRelation: "teachers";
            referencedColumns: ["id"];
          },
        ];
      };
      schedule_versions: {
        Row: {
          id: string; academic_year_id: string; created_by: string; created_at: string;
          published_at: string | null; horizon_start: string; horizon_end: string;
          master_revision: string; base_published_id: string | null; status: "draft" | "published" | "archived";
          snapshot: Json; result: Json;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      workload_tracker: {
        Row: {
          academic_year_id: string;
          evening_used: number;
          id: string;
          main_used: number;
          remedial_used: number;
          teacher_id: string;
        };
        Insert: {
          academic_year_id: string;
          evening_used?: number;
          id?: string;
          main_used?: number;
          remedial_used?: number;
          teacher_id: string;
        };
        Update: {
          academic_year_id?: string;
          evening_used?: number;
          id?: string;
          main_used?: number;
          remedial_used?: number;
          teacher_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "workload_tracker_academic_year_id_fkey";
            columns: ["academic_year_id"];
            isOneToOne: false;
            referencedRelation: "academic_years";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "workload_tracker_teacher_id_fkey";
            columns: ["teacher_id"];
            isOneToOne: false;
            referencedRelation: "teachers";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      export_school_backup: { Args: Record<string, never>; Returns: Json };
      reset_school_data: { Args: { p_scope: string; p_confirmation: string; p_backup: Json }; Returns: undefined };
      get_schedule_master: { Args: { p_year: string }; Returns: Json };
      get_published_schedule: { Args: { p_year: string }; Returns: Json };
      save_schedule_draft: { Args: { p_year: string; p_actor: string; p_revision: string;
        p_previous: string | null; p_snapshot: Json; p_result: Json }; Returns: string };
      publish_schedule_draft: { Args: { p_version: string; p_actor: string }; Returns: string };
      import_school_data: { Args: { draft: Json }; Returns: Json };
      school_role: { Args: Record<string, never>; Returns: string | null };
    };
    Enums: {
      class_group: "Junior" | "Middle" | "Senior";
      day_of_week: "MON" | "TUE" | "WED" | "THU" | "FRI" | "SAT";
      slot_kind: "main" | "remedial" | "evening";
      subject_type: "Core" | "Special" | "Parallel";
      teacher_category: "TGT" | "PGT" | "Special" | "Admin";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      class_group: ["Junior", "Middle", "Senior"],
      day_of_week: ["MON", "TUE", "WED", "THU", "FRI", "SAT"],
      slot_kind: ["main", "remedial", "evening"],
      subject_type: ["Core", "Special", "Parallel"],
      teacher_category: ["TGT", "PGT", "Special", "Admin"],
    },
  },
} as const;

