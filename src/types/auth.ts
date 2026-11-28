export type Lang = 'hi' | 'en';

export interface AppConfig {
  googleConfigured: boolean;
  clientIdMasked: string | null;
  appUrl: string;
  callbackUrl: string;
}

export interface D1User {
  id: string;
  google_id: string;
  email: string;
  name: string;
  picture: string;
  created_at: string;
  last_login_at: string;
  source: 'google_live' | 'sandbox_sim';
}

export interface D1Session {
  idMasked: string;
  user_id: string;
  expires_at: string;
  created_at: string;
  auth_mode: 'google_live' | 'sandbox_sim';
  isCurrent?: boolean;
}

export interface SqlTrace {
  id: string;
  timestamp: string;
  operation: string;
  sql: string;
  paramsPreview: string[];
  rowsAffected: number;
}

export interface D1InspectData {
  users: D1User[];
  sessions: D1Session[];
  sqlTrace: SqlTrace[];
}
