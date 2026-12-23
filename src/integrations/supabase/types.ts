export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      app_settings: {
        Row: {
          id: number
          monthly_leaderboard_enabled: boolean
          prize_rank_1_image_url: string | null
          prize_rank_1_text: string | null
          prize_rank_2_image_url: string | null
          prize_rank_2_text: string | null
          prize_rank_3_image_url: string | null
          prize_rank_3_text: string | null
          sale_start_time: string | null
          site_wide_sale_active: boolean
          site_wide_sale_percent: number | null
        }
        Insert: {
          id?: number
          monthly_leaderboard_enabled?: boolean
          prize_rank_1_image_url?: string | null
          prize_rank_1_text?: string | null
          prize_rank_2_image_url?: string | null
          prize_rank_2_text?: string | null
          prize_rank_3_image_url?: string | null
          prize_rank_3_text?: string | null
          sale_start_time?: string | null
          site_wide_sale_active?: boolean
          site_wide_sale_percent?: number | null
        }
        Update: {
          id?: number
          monthly_leaderboard_enabled?: boolean
          prize_rank_1_image_url?: string | null
          prize_rank_1_text?: string | null
          prize_rank_2_image_url?: string | null
          prize_rank_2_text?: string | null
          prize_rank_3_image_url?: string | null
          prize_rank_3_text?: string | null
          sale_start_time?: string | null
          site_wide_sale_active?: boolean
          site_wide_sale_percent?: number | null
        }
        Relationships: []
      }
      box_breaks: {
        Row: {
          created_at: string
          id: string
          image_url: string | null
          price_per_slot: number
          status: string
          title: string
          total_slots: number
          youtube_video_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          image_url?: string | null
          price_per_slot?: number
          status?: string
          title: string
          total_slots: number
          youtube_video_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          image_url?: string | null
          price_per_slot?: number
          status?: string
          title?: string
          total_slots?: number
          youtube_video_id?: string | null
        }
        Relationships: []
      }
      break_slot_claims: {
        Row: {
          break_id: string
          buyer_name: string
          buyer_session_id: string
          claimed_at: string
          created_at: string
          id: string
          slot_number: number
          status: string
        }
        Insert: {
          break_id: string
          buyer_name: string
          buyer_session_id: string
          claimed_at?: string
          created_at?: string
          id?: string
          slot_number: number
          status?: string
        }
        Update: {
          break_id?: string
          buyer_name?: string
          buyer_session_id?: string
          claimed_at?: string
          created_at?: string
          id?: string
          slot_number?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "break_slot_claims_break_id_fkey"
            columns: ["break_id"]
            isOneToOne: false
            referencedRelation: "box_breaks"
            referencedColumns: ["id"]
          },
        ]
      }
      cards: {
        Row: {
          card_number: string | null
          card_set: string | null
          category: string | null
          cert_number: string | null
          condition: string | null
          created_at: string
          grade: string | null
          grading_company: string | null
          id: string
          is_preorder: boolean
          is_vintage: boolean
          item_type: string
          language: string
          name: string
          photo_url: string | null
          photo_urls: string[]
          population_count: number | null
          population_note: string | null
          pre_sale_price: number | null
          price: number
          quantity_available: number
          quantity_total: number
          rarity: string | null
          sale_price: number | null
          shipping_tier: string | null
          slab_description: string | null
          status: string
          tcg_image_url: string | null
          video_url: string | null
          visual_tier: string
          weight_grams: number | null
        }
        Insert: {
          card_number?: string | null
          card_set?: string | null
          category?: string | null
          cert_number?: string | null
          condition?: string | null
          created_at?: string
          grade?: string | null
          grading_company?: string | null
          id?: string
          is_preorder?: boolean
          is_vintage?: boolean
          item_type?: string
          language?: string
          name: string
          photo_url?: string | null
          photo_urls?: string[]
          population_count?: number | null
          population_note?: string | null
          pre_sale_price?: number | null
          price?: number
          quantity_available?: number
          quantity_total?: number
          rarity?: string | null
          sale_price?: number | null
          shipping_tier?: string | null
          slab_description?: string | null
          status?: string
          tcg_image_url?: string | null
          video_url?: string | null
          visual_tier?: string
          weight_grams?: number | null
        }
        Update: {
          card_number?: string | null
          card_set?: string | null
          category?: string | null
          cert_number?: string | null
          condition?: string | null
          created_at?: string
          grade?: string | null
          grading_company?: string | null
          id?: string
          is_preorder?: boolean
          is_vintage?: boolean
          item_type?: string
          language?: string
          name?: string
          photo_url?: string | null
          photo_urls?: string[]
          population_count?: number | null
          population_note?: string | null
          pre_sale_price?: number | null
          price?: number
          quantity_available?: number
          quantity_total?: number
          rarity?: string | null
          sale_price?: number | null
          shipping_tier?: string | null
          slab_description?: string | null
          status?: string
          tcg_image_url?: string | null
          video_url?: string | null
          visual_tier?: string
          weight_grams?: number | null
        }
        Relationships: []
      }
      auction_items: {
        Row: {
          bid_count: number
          bid_increment: number
          created_at: string
          current_bid: number | null
          current_bid_name: string | null
          current_bid_session_id: string | null
          description: string | null
          end_time: string
          ended_via_buy_now: boolean
          id: string
          photo_url: string | null
          photo_urls: string[]
          source_card_id: string | null
          start_time: string
          starting_price: number
          status: string
          title: string
          video_url: string | null
          winner_amount: number | null
          winner_name: string | null
          winner_session_id: string | null
        }
        Insert: {
          bid_count?: number
          bid_increment?: number
          created_at?: string
          current_bid?: number | null
          current_bid_name?: string | null
          current_bid_session_id?: string | null
          description?: string | null
          end_time: string
          ended_via_buy_now?: boolean
          id?: string
          photo_url?: string | null
          photo_urls?: string[]
          source_card_id?: string | null
          start_time: string
          starting_price?: number
          status?: string
          title: string
          video_url?: string | null
          winner_amount?: number | null
          winner_name?: string | null
          winner_session_id?: string | null
        }
        Update: {
          bid_count?: number
          bid_increment?: number
          created_at?: string
          current_bid?: number | null
          current_bid_name?: string | null
          current_bid_session_id?: string | null
          description?: string | null
          end_time?: string
          ended_via_buy_now?: boolean
          id?: string
          photo_url?: string | null
          photo_urls?: string[]
          source_card_id?: string | null
          start_time?: string
          starting_price?: number
          status?: string
          title?: string
          video_url?: string | null
          winner_amount?: number | null
          winner_name?: string | null
          winner_session_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "auction_items_source_card_id_fkey"
            columns: ["source_card_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["id"]
          },
        ]
      }
      auction_bids: {
        Row: {
          amount: number
          auction_item_id: string
          buyer_name: string
          buyer_phone: string | null
          buyer_session_id: string
          created_at: string
          id: string
        }
        Insert: {
          amount: number
          auction_item_id: string
          buyer_name: string
          buyer_phone?: string | null
          buyer_session_id: string
          created_at?: string
          id?: string
        }
        Update: {
          amount?: number
          auction_item_id?: string
          buyer_name?: string
          buyer_phone?: string | null
          buyer_session_id?: string
          created_at?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "auction_bids_auction_item_id_fkey"
            columns: ["auction_item_id"]
            isOneToOne: false
            referencedRelation: "auction_items"
            referencedColumns: ["id"]
          },
        ]
      }
      blocked_bidders: {
        Row: {
          blocked_at: string
          id: string
          phone: string
          reason: string | null
        }
        Insert: {
          blocked_at?: string
          id?: string
          phone: string
          reason?: string | null
        }
        Update: {
          blocked_at?: string
          id?: string
          phone?: string
          reason?: string | null
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          buyer_session_id: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
        }
        Insert: {
          auth: string
          buyer_session_id: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
        }
        Update: {
          auth?: string
          buyer_session_id?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
        }
        Relationships: []
      }
      coming_soon_notifications: {
        Row: {
          buyer_email: string | null
          buyer_name: string | null
          buyer_phone: string | null
          buyer_session_id: string | null
          card_id: string
          card_name: string
          channel: string
          created_at: string
          id: string
          notified_at: string | null
          source: string
        }
        Insert: {
          buyer_email?: string | null
          buyer_name?: string | null
          buyer_phone?: string | null
          buyer_session_id?: string | null
          card_id: string
          card_name: string
          channel?: string
          created_at?: string
          id?: string
          notified_at?: string | null
          source?: string
        }
        Update: {
          buyer_email?: string | null
          buyer_name?: string | null
          buyer_phone?: string | null
          buyer_session_id?: string | null
          card_id?: string
          card_name?: string
          channel?: string
          created_at?: string
          id?: string
          notified_at?: string | null
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "coming_soon_notifications_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["id"]
          },
        ]
      }
      claims: {
        Row: {
          buyer_name: string
          buyer_phone: string | null
          buyer_session_id: string
          card_id: string
          claimed_at: string
          created_at: string
          id: string
          quantity: number
          status: string
          unit_price: number
        }
        Insert: {
          buyer_name: string
          buyer_phone?: string | null
          buyer_session_id: string
          card_id: string
          claimed_at?: string
          created_at?: string
          id?: string
          quantity: number
          status?: string
          unit_price: number
        }
        Update: {
          buyer_name?: string
          buyer_phone?: string | null
          buyer_session_id?: string
          card_id?: string
          claimed_at?: string
          created_at?: string
          id?: string
          quantity?: number
          status?: string
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "claims_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["id"]
          },
        ]
      }
      live_chat_messages: {
        Row: {
          break_id: string
          created_at: string
          display_name: string
          id: string
          message: string
        }
        Insert: {
          break_id: string
          created_at?: string
          display_name: string
          id?: string
          message: string
        }
        Update: {
          break_id?: string
          created_at?: string
          display_name?: string
          id?: string
          message?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_chat_messages_break_id_fkey"
            columns: ["break_id"]
            isOneToOne: false
            referencedRelation: "box_breaks"
            referencedColumns: ["id"]
          },
        ]
      }
      sales: {
        Row: {
          created_at: string
          ended_at: string | null
          id: string
          name: string
          prize_image_url: string | null
          prize_text: string | null
          started_at: string
        }
        Insert: {
          created_at?: string
          ended_at?: string | null
          id?: string
          name: string
          prize_image_url?: string | null
          prize_text?: string | null
          started_at?: string
        }
        Update: {
          created_at?: string
          ended_at?: string | null
          id?: string
          name?: string
          prize_image_url?: string | null
          prize_text?: string | null
          started_at?: string
        }
        Relationships: []
      }
      settings: {
        Row: {
          id: number
          is_hot_sale_active: boolean
        }
        Insert: {
          id?: number
          is_hot_sale_active?: boolean
        }
        Update: {
          id?: number
          is_hot_sale_active?: boolean
        }
        Relationships: []
      }
      transactions: {
        Row: {
          auction_item_id: string | null
          buyer_name: string
          buyer_phone: string | null
          buyer_session_id: string | null
          card_name: string
          claim_id: string | null
          final_price: number
          id: string
          order_id: string
          original_card_id: string | null
          photo_url: string | null
          quantity: number
          sale_id: string | null
          transaction_date: string
        }
        Insert: {
          auction_item_id?: string | null
          buyer_name: string
          buyer_phone?: string | null
          buyer_session_id?: string | null
          card_name: string
          claim_id?: string | null
          final_price: number
          id?: string
          order_id?: string
          original_card_id?: string | null
          photo_url?: string | null
          quantity?: number
          sale_id?: string | null
          transaction_date?: string
        }
        Update: {
          auction_item_id?: string | null
          buyer_name?: string
          buyer_phone?: string | null
          buyer_session_id?: string | null
          card_name?: string
          claim_id?: string | null
          final_price?: number
          id?: string
          order_id?: string
          original_card_id?: string | null
          photo_url?: string | null
          quantity?: number
          sale_id?: string | null
          transaction_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "transactions_auction_item_id_fkey"
            columns: ["auction_item_id"]
            isOneToOne: false
            referencedRelation: "auction_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_claim_id_fkey"
            columns: ["claim_id"]
            isOneToOne: false
            referencedRelation: "claims"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_original_card_id_fkey"
            columns: ["original_card_id"]
            isOneToOne: false
            referencedRelation: "cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_sale_id_fkey"
            columns: ["sale_id"]
            isOneToOne: false
            referencedRelation: "sales"
            referencedColumns: ["id"]
          },
        ]
      }
      site_visits: {
        Row: {
          browser: string | null
          browser_version: string | null
          created_at: string
          device_type: string
          entry_path: string
          id: string
          last_seen_at: string
          os: string | null
          referrer: string | null
          user_agent: string | null
          visitor_id: string
        }
        Insert: {
          browser?: string | null
          browser_version?: string | null
          created_at?: string
          device_type: string
          entry_path: string
          id?: string
          last_seen_at?: string
          os?: string | null
          referrer?: string | null
          user_agent?: string | null
          visitor_id: string
        }
        Update: {
          browser?: string | null
          browser_version?: string | null
          created_at?: string
          device_type?: string
          entry_path?: string
          id?: string
          last_seen_at?: string
          os?: string | null
          referrer?: string | null
          user_agent?: string | null
          visitor_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      get_visitor_overview: {
        Args: { _days?: number }
        Returns: {
          total_visits: number
          unique_visitors: number
          avg_duration_seconds: number
          visits_today: number
          visits_last_7_days: number
        }[]
      }
      get_device_breakdown: {
        Args: { _days?: number }
        Returns: { device_type: string; visits: number }[]
      }
      get_browser_breakdown: {
        Args: { _days?: number }
        Returns: { browser: string; visits: number }[]
      }
      get_os_breakdown: {
        Args: { _days?: number }
        Returns: { os: string; visits: number }[]
      }
      get_daily_visits: {
        Args: { _days?: number }
        Returns: { visit_date: string; visits: number; unique_visitors: number }[]
      }
      get_top_entry_pages: {
        Args: { _days?: number }
        Returns: { entry_path: string; visits: number }[]
      }
      get_referrer_breakdown: {
        Args: { _days?: number }
        Returns: { referrer: string; visits: number }[]
      }
      record_notify_opt_in: {
        Args: {
          _card_id: string
          _buyer_email: string
          _buyer_name?: string | null
          _buyer_phone?: string | null
          _session_id?: string | null
          _source?: string
        }
        Returns: { ok: boolean; already_subscribed: boolean }
      }
      get_notify_opt_in_summary: {
        Args: { _days?: number }
        Returns: {
          total_opt_ins: number
          unique_users: number
          unique_items: number
          opt_ins_today: number
        }[]
      }
      get_notify_opt_in_by_item: {
        Args: { _days?: number }
        Returns: {
          card_id: string
          card_name: string
          total_opt_ins: number
          unique_users: number
        }[]
      }
      get_recent_notify_opt_ins: {
        Args: { _days?: number; _limit?: number }
        Returns: {
          id: string
          card_id: string
          card_name: string
          buyer_name: string | null
          buyer_email: string | null
          buyer_phone: string | null
          channel: string
          source: string
          notified_at: string | null
          created_at: string
        }[]
      }
      get_opt_ins_for_card: {
        Args: { _card_id: string }
        Returns: {
          id: string
          buyer_name: string | null
          buyer_email: string | null
          buyer_phone: string | null
          channel: string
          notified_at: string | null
          created_at: string
        }[]
      }
      mark_opt_ins_notified: {
        Args: { _card_id: string; _ids: string[] }
        Returns: number
      }
      get_coming_soon_interest_counts: {
        Args: never
        Returns: {
          card_id: string
          interested_count: number
        }[]
      }
      get_coming_soon_interest_count: {
        Args: { _card_id: string }
        Returns: number
      }
      admin_release_claim: { Args: { _claim_id: string }; Returns: undefined }
      admin_cancel_order: { Args: { _order_id: string }; Returns: Json }
      admin_release_break_slot_claim: { Args: { _claim_id: string }; Returns: undefined }
      admin_mark_break_slot_sold: {
        Args: { _claim_id: string }
        Returns: {
          break_id: string
          buyer_name: string
          buyer_session_id: string
          claimed_at: string
          created_at: string
          id: string
          slot_number: number
          status: string
        }
        SetofOptions: {
          from: "*"
          to: "break_slot_claims"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      claim_break_slots: {
        Args: {
          _break_id: string
          _buyer_name: string
          _session_id: string
          _slot_numbers: number[]
        }
        Returns: {
          break_id: string
          buyer_name: string
          buyer_session_id: string
          claimed_at: string
          created_at: string
          id: string
          slot_number: number
          status: string
        }[]
        SetofOptions: {
          from: "*"
          to: "break_slot_claims"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      release_break_slot_claim: { Args: { _claim_id: string; _session_id: string }; Returns: undefined }
      release_expired_break_slot_claims: { Args: never; Returns: undefined }
      finalize_break_slot_claims: {
        Args: { _break_id: string; _session_id: string }
        Returns: {
          break_id: string
          buyer_name: string
          buyer_session_id: string
          claimed_at: string
          created_at: string
          id: string
          slot_number: number
          status: string
        }[]
        SetofOptions: {
          from: "*"
          to: "break_slot_claims"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      apply_site_wide_sale: { Args: { _percent: number; _exclude_coming_soon?: boolean }; Returns: undefined }
      admin_delete_empty_sale: { Args: { _sale_id: string }; Returns: undefined }
      heartbeat_site_visit: { Args: { _visit_id: string }; Returns: undefined }
      is_admin: { Args: never; Returns: boolean }
      claim_units: {
        Args: {
          _buyer_name: string
          _buyer_phone?: string
          _card_id: string
          _quantity: number
          _session_id: string
        }
        Returns: {
          buyer_name: string
          buyer_phone: string | null
          buyer_session_id: string
          card_id: string
          claimed_at: string
          created_at: string
          id: string
          quantity: number
          status: string
          unit_price: number
        }
        SetofOptions: {
          from: "*"
          to: "claims"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      get_my_claims: {
        Args: { _session_id: string }
        Returns: {
          buyer_name: string
          buyer_phone: string | null
          buyer_session_id: string
          card_id: string
          claimed_at: string
          created_at: string
          id: string
          quantity: number
          status: string
          unit_price: number
        }[]
        SetofOptions: {
          from: "*"
          to: "claims"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      end_active_sale: {
        Args: never
        Returns: {
          created_at: string
          ended_at: string | null
          id: string
          name: string
          prize_image_url: string | null
          prize_text: string | null
          started_at: string
        }
        SetofOptions: {
          from: "*"
          to: "sales"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      end_site_wide_sale: { Args: never; Returns: undefined }
      finalize_claims: {
        Args: { _session_id: string }
        Returns: {
          buyer_name: string
          buyer_phone: string | null
          buyer_session_id: string
          card_id: string
          claimed_at: string
          created_at: string
          id: string
          quantity: number
          status: string
          unit_price: number
        }[]
        SetofOptions: {
          from: "*"
          to: "claims"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_active_sale_id: { Args: never; Returns: string }
      get_monthly_leaderboard: {
        Args: never
        Returns: {
          buyer_name: string
          purchases: number
          xp: number
        }[]
      }
      get_sale_leaderboard: {
        Args: { _sale_id: string }
        Returns: {
          buyer_name: string
          purchases: number
          xp: number
        }[]
      }
      list_sales: {
        Args: never
        Returns: {
          ended_at: string
          id: string
          name: string
          prize_image_url: string
          prize_text: string
          started_at: string
          total_xp: number
          transaction_count: number
        }[]
      }
      mark_all_preorders_ready_stock: { Args: never; Returns: number }
      mark_claim_as_sold: {
        Args: {
          _buyer_name: string
          _buyer_phone?: string
          _claim_id: string
          _final_price: number
        }
        Returns: {
          buyer_name: string
          buyer_phone: string | null
          buyer_session_id: string
          card_id: string
          claimed_at: string
          created_at: string
          id: string
          quantity: number
          status: string
          unit_price: number
        }
        SetofOptions: {
          from: "*"
          to: "claims"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_push_subscription: {
        Args: { _auth: string; _endpoint: string; _p256dh: string; _session_id: string }
        Returns: undefined
      }
      release_claim: { Args: { _claim_id: string; _session_id: string }; Returns: undefined }
      release_expired_claims: { Args: never; Returns: undefined }
      reserve_card_for_auction: { Args: { _card_id: string }; Returns: undefined }
      release_card_from_auction: { Args: { _card_id: string }; Returns: undefined }
      sync_auction_statuses: { Args: never; Returns: undefined }
      buy_now_auction: {
        Args: {
          _auction_item_id: string
          _buyer_name: string
          _buyer_phone?: string
          _session_id: string
        }
        Returns: {
          bid_count: number
          bid_increment: number
          created_at: string
          current_bid: number | null
          current_bid_name: string | null
          current_bid_session_id: string | null
          description: string | null
          end_time: string
          ended_via_buy_now: boolean
          id: string
          photo_url: string | null
          photo_urls: string[]
          source_card_id: string | null
          start_time: string
          starting_price: number
          status: string
          title: string
          video_url: string | null
          winner_amount: number | null
          winner_name: string | null
          winner_session_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "auction_items"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_resume_bidding: {
        Args: { _auction_item_id: string }
        Returns: {
          bid_count: number
          bid_increment: number
          created_at: string
          current_bid: number | null
          current_bid_name: string | null
          current_bid_session_id: string | null
          description: string | null
          end_time: string
          ended_via_buy_now: boolean
          id: string
          photo_url: string | null
          photo_urls: string[]
          source_card_id: string | null
          start_time: string
          starting_price: number
          status: string
          title: string
          video_url: string | null
          winner_amount: number | null
          winner_name: string | null
          winner_session_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "auction_items"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_ban_and_undo_bids: {
        Args: { _phone: string; _reason?: string }
        Returns: {
          bid_count: number
          bid_increment: number
          created_at: string
          current_bid: number | null
          current_bid_name: string | null
          current_bid_session_id: string | null
          description: string | null
          end_time: string
          ended_via_buy_now: boolean
          id: string
          photo_url: string | null
          photo_urls: string[]
          source_card_id: string | null
          start_time: string
          starting_price: number
          status: string
          title: string
          video_url: string | null
          winner_amount: number | null
          winner_name: string | null
          winner_session_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "auction_items"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      place_bid: {
        Args: {
          _amount: number
          _auction_item_id: string
          _buyer_name: string
          _buyer_phone?: string
          _session_id: string
        }
        Returns: {
          bid_count: number
          bid_increment: number
          created_at: string
          current_bid: number | null
          current_bid_name: string | null
          current_bid_session_id: string | null
          description: string | null
          end_time: string
          ended_via_buy_now: boolean
          id: string
          photo_url: string | null
          photo_urls: string[]
          source_card_id: string | null
          start_time: string
          starting_price: number
          status: string
          title: string
          video_url: string | null
          winner_amount: number | null
          winner_name: string | null
          winner_session_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "auction_items"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      get_my_bids: {
        Args: { _session_id: string }
        Returns: {
          amount: number
          auction_item_id: string
          buyer_name: string
          buyer_phone: string | null
          buyer_session_id: string
          created_at: string
          id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "auction_bids"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      finalize_auction_sale: {
        Args: { _auction_item_id: string }
        Returns: {
          auction_item_id: string | null
          buyer_name: string
          buyer_phone: string | null
          buyer_session_id: string | null
          card_name: string
          claim_id: string | null
          final_price: number
          id: string
          order_id: string
          original_card_id: string | null
          photo_url: string | null
          quantity: number
          sale_id: string | null
          transaction_date: string
        }
        SetofOptions: {
          from: "*"
          to: "transactions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      unrecord_auction_sale: { Args: { _auction_item_id: string }; Returns: undefined }
      start_sale: {
        Args: { _name: string }
        Returns: {
          created_at: string
          ended_at: string | null
          id: string
          name: string
          prize_image_url: string | null
          prize_text: string | null
          started_at: string
        }
        SetofOptions: {
          from: "*"
          to: "sales"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_hot_sale_status: {
        Args: { _is_active: boolean }
        Returns: {
          id: number
          is_hot_sale_active: boolean
        }
        SetofOptions: {
          from: "*"
          to: "settings"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_sale_prize: {
        Args: {
          _prize_image_url: string
          _prize_text: string
          _sale_id: string
        }
        Returns: {
          created_at: string
          ended_at: string | null
          id: string
          name: string
          prize_image_url: string | null
          prize_text: string | null
          started_at: string
        }
        SetofOptions: {
          from: "*"
          to: "sales"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
