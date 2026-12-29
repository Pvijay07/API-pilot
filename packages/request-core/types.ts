export type HttpMethod =
  | "GET"
  | "POST"
  | "PUT"
  | "PATCH"
  | "DELETE"
  | "HEAD"
  | "OPTIONS";

export type RequestProtocol = "http" | "graphql" | "websocket" | "sse" | "grpc";

export interface KeyValuePair {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
  description?: string;
  type?: "text" | "file";
  filePath?: string;
}

export interface RequestSettings {
  timeoutMs?: number;
  followRedirects?: boolean;
  maxRedirects?: number;
  verifySsl?: boolean;
  proxyUrl?: string;
  sendCookies?: boolean;
}

export interface RequestExample {
  id: string;
  name: string;
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  contentType?: string;
  createdAt: string;
}

export interface VariableExtractionRule {
  id: string;
  enabled: boolean;
  source: "json_path" | "header" | "status";
  path: string;
  targetScope: "environment" | "collection" | "global";
  targetKey: string;
}

export interface GraphQLConfig {
  query: string;
  variables: string;
  operationName?: string;
}

export interface WebSocketMessage {
  id: string;
  direction: "sent" | "received" | "system";
  data: string;
  timestamp: string;
}

export interface SseEvent {
  id: string;
  event: string;
  data: string;
  eventId?: string;
  timestamp: string;
}

export interface CollectionFolder {
  id: string;
  name: string;
  collectionName: string;
  parentId?: string | null;
  description?: string;
}

export interface CollectionMeta {
  name: string;
  description?: string;
  variables?: Record<string, string>;
  authType?: RequestAuthType;
}

export interface ApiRequest {
  id: string;
  name: string;
  collectionName?: string;
  folderId?: string | null;
  description?: string;
  tags?: string[];
  protocol?: RequestProtocol;
  method: HttpMethod;
  url: string;
  queryParams?: KeyValuePair[];
  headers: KeyValuePair[];
  body: string;
  bodyType: "none" | "json" | "text" | "urlencoded" | "form" | "graphql";
  formData?: KeyValuePair[];
  graphql?: GraphQLConfig;
  authType?: RequestAuthType;
  preRequestScript?: string;
  postResponseScript?: string;
  extractors?: VariableExtractionRule[];
  examples?: RequestExample[];
  settings?: RequestSettings;
}

export type RequestAuthType =
  | "none"
  | "inherit"
  | "bearer"
  | "basic"
  | "api_key"
  | "oauth2"
  | "digest"
  | "aws_sigv4";

export type RequestAuthInput =
  | { type: "bearer"; token: string }
  | { type: "basic"; username: string; password: string }
  | { type: "api_key"; key: string; value: string; addTo: "header" | "query" }
  | {
      type: "oauth2";
      accessToken: string;
      refreshToken?: string;
      tokenUrl?: string;
      clientId?: string;
      clientSecret?: string;
      expiresAt?: number;
      scope?: string;
    }
  | { type: "digest"; username: string; password: string }
  | {
      type: "aws_sigv4";
      accessKeyId: string;
      secretAccessKey: string;
      sessionToken?: string;
      region: string;
      service: string;
    };

export interface RequestAuthStatus {
  configured: boolean;
  type: RequestAuthType;
}

export interface RedirectHop {
  url: string;
  status: number;
  location?: string;
}

export interface TimingBreakdown {
  totalMs: number;
  dnsMs?: number;
  tcpMs?: number;
  tlsMs?: number;
  ttfbMs: number;
  downloadMs: number;
}

export interface CookieEntry {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires?: string;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: string;
}

export interface ConsoleLogEntry {
  id: string;
  level: "log" | "info" | "warn" | "error";
  message: string;
  timestamp: string;
  source: "request" | "response" | "pre_script" | "post_script" | "system";
}

export interface ApiResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  durationMs: number;
  sizeBytes: number;
  truncated: boolean;
  bodyEncoding?: "utf8" | "base64";
  contentType?: string;
  cookies?: CookieEntry[];
  redirectChain?: RedirectHop[];
  timing?: TimingBreakdown;
  consoleLogs?: ConsoleLogEntry[];
}

export interface Assertion {
  id: string;
  name: string;
  type: "status" | "json_path" | "header" | "response_time";
  path?: string;
  operator:
    | "equals"
    | "not_equals"
    | "exists"
    | "not_exists"
    | "contains"
    | "matches"
    | "greater_than"
    | "less_than";
  expected?: unknown;
  enabled: boolean;
}

export interface AssertionResult {
  id: string;
  name: string;
  passed: boolean;
  actual?: unknown;
  expected?: unknown;
  message: string;
}

export interface ExecuteInput extends Omit<ApiRequest, "id" | "name"> {
  requestId?: string;
  environmentId?: string;
  collectionName?: string;
  queryParams?: KeyValuePair[];
  timeoutMs?: number;
  environment: Record<string, string>;
  collectionVariables?: Record<string, string>;
  globalVariables?: Record<string, string>;
  settings?: RequestSettings;
}

export interface ScriptExecutionInput {
  phase: "pre" | "post";
  script: string;
  request: {
    method: HttpMethod;
    url: string;
    headers: KeyValuePair[];
    queryParams: KeyValuePair[];
    body: string;
    bodyType: ApiRequest["bodyType"];
  };
  response?: {
    status: number;
    statusText: string;
    headers: Record<string, string>;
    body: string;
    durationMs: number;
    sizeBytes: number;
  };
  environment: Record<string, string>;
  collectionVariables: Record<string, string>;
  globalVariables: Record<string, string>;
  timeoutMs?: number;
}

export interface ScriptExecutionOutput {
  request: ScriptExecutionInput["request"];
  environmentUpdates: Record<string, string | null>;
  collectionUpdates: Record<string, string | null>;
  globalUpdates: Record<string, string | null>;
  assertions: AssertionResult[];
  consoleLogs: ConsoleLogEntry[];
  error?: string;
}

export interface OAuth2FlowInput {
  grantType: "authorization_code_pkce" | "client_credentials" | "password";
  authorizationUrl?: string;
  tokenUrl: string;
  clientId: string;
  clientSecret?: string;
  scope?: string;
  username?: string;
  password?: string;
}

export interface OAuth2TokenResult {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  scope?: string;
  tokenType?: string;
}

export interface MockRoute {
  id: string;
  method: HttpMethod;
  path: string;
  status: number;
  headers: Record<string, string>;
  body: string;
  delayMs?: number;
  enabled: boolean;
}

export interface MockServerStatus {
  running: boolean;
  port: number;
  url?: string;
  routeCount: number;
  logs: Array<{
    id: string;
    method: string;
    path: string;
    status: number;
    timestamp: string;
  }>;
}

export interface SecurityFinding {
  id: string;
  severity: "critical" | "high" | "medium" | "low" | "info";
  title: string;
  description: string;
  recommendation: string;
  source: "static" | "ai";
}

export interface DiagnosisInput {
  method: string;
  urlTemplate: string;
  statusCode: number;
  durationMs: number;
  responsePreview: string;
  failedAssertions: Array<{
    name: string;
    expected?: unknown;
    actual?: unknown;
  }>;
  requestHeaders?: Array<{ key: string; value: string }>;
  requestBodyPreview?: string;
}

export interface ProposedRequestPatch {
  url?: string;
  method?: HttpMethod;
  headers?: Array<{ key: string; value: string }>;
  body?: string;
  reason: string;
}

export interface ApiDiagnosis {
  summary: string;
  category:
    | "authentication"
    | "validation"
    | "network"
    | "server"
    | "contract"
    | "unexpected_result"
    | "other";
  evidence: string[];
  possibleCauses: string[];
  nextSteps: string[];
  proposedAssertions: Array<{
    name: string;
    path: string;
    operator: "exists" | "equals";
    expected?: unknown;
  }>;
  proposedPatch?: ProposedRequestPatch;
}

export interface GeneratedRequestDraft {
  name: string;
  method: HttpMethod;
  url: string;
  queryParams: Array<{ key: string; value: string }>;
  headers: Array<{ key: string; value: string }>;
  bodyType: ApiRequest["bodyType"];
  body: string;
  description?: string;
}

export interface GeneratedTestsDraft {
  assertions: Array<{
    name: string;
    type: Assertion["type"];
    path?: string;
    operator: Assertion["operator"];
    expected?: unknown;
  }>;
  script: string;
  notes: string[];
}

export interface AiChatMessage {
  role: "user" | "assistant";
  content: string;
  timestamp: string;
}

export type AiProviderKind =
  | "openai_compatible"
  | "anthropic"
  | "gemini"
  | "ollama";

export interface AiProviderSettings {
  kind?: AiProviderKind;
  endpoint: string;
  model: string;
  apiKey?: string;
}

export interface AiProviderStatus {
  configured: boolean;
  kind?: AiProviderKind;
  endpoint?: string;
  model?: string;
}

export interface CloudSession {
  connected: boolean;
  serverUrl?: string;
  email?: string;
}

export interface CloudItem {
  id: string;
  name: string;
  role?: string;
  workspace_id?: string;
  project_id?: string;
  parent_id?: string | null;
  method?: HttpMethod;
  url?: string;
  config_json?: Record<string, unknown>;
  version?: number;
  updated_at?: string;
}

export type TeamRole = "owner" | "admin" | "member" | "viewer";

export interface TeamMember {
  user_id: string;
  email: string;
  role: TeamRole;
  created_at: string;
}

export interface TeamInvitation {
  id: string;
  email: string;
  role: Exclude<TeamRole, "owner">;
  inviteToken?: string;
  expires_at: string;
  accepted_at?: string | null;
  created_at: string;
}

export interface AuditLogItem {
  id: string;
  action: string;
  actor_email?: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface CloudBridge {
  getCloudSession: () => Promise<CloudSession>;
  cloudLogin: (input: {
    serverUrl: string;
    email: string;
    password: string;
    register?: boolean;
    workspaceName?: string;
  }) => Promise<CloudSession>;
  cloudLogout: () => Promise<void>;
  cloudListWorkspaces: () => Promise<CloudItem[]>;
  cloudCreateWorkspace: (name: string) => Promise<CloudItem>;
  cloudListProjects: (workspaceId: string) => Promise<CloudItem[]>;
  cloudCreateProject: (workspaceId: string, name: string) => Promise<CloudItem>;
  cloudListCollections: (projectId: string) => Promise<CloudItem[]>;
  cloudCreateCollection: (projectId: string, name: string) => Promise<CloudItem>;
  cloudListRequests: (collectionId: string) => Promise<CloudItem[]>;
  cloudSyncRequest: (
    collectionId: string,
    request: {
      name: string;
      method: HttpMethod;
      url: string;
      config: Record<string, unknown>;
    },
  ) => Promise<CloudItem>;
  cloudListMembers: (workspaceId: string) => Promise<TeamMember[]>;
  cloudInviteMember: (workspaceId: string, email: string, role: Exclude<TeamRole, "owner">) => Promise<TeamInvitation>;
  cloudListInvitations: (workspaceId: string) => Promise<TeamInvitation[]>;
  cloudRevokeInvitation: (workspaceId: string, inviteId: string) => Promise<void>;
  cloudUpdateMemberRole: (workspaceId: string, userId: string, role: Exclude<TeamRole, "owner">) => Promise<void>;
  cloudRemoveMember: (workspaceId: string, userId: string) => Promise<void>;
  cloudListAuditLogs: (workspaceId: string) => Promise<AuditLogItem[]>;
}

export interface GitStatus {
  repositoryPath: string;
  branch: string;
  changedFiles: string[];
  ahead: number;
  behind: number;
  hasRemote: boolean;
}

export interface GitBridge {
  chooseRepository: () => Promise<GitStatus | null>;
  status: () => Promise<GitStatus>;
  initialize: () => Promise<GitStatus>;
  commit: (message: string) => Promise<GitStatus>;
  pull: () => Promise<GitStatus>;
  push: () => Promise<GitStatus>;
}

export interface DesktopBridge {
  executeRequest: (input: ExecuteInput) => Promise<ApiResponse>;
  cancelRequest: (requestId?: string) => Promise<void>;
  pickFile: () => Promise<string | null>;
  runScript: (input: ScriptExecutionInput) => Promise<ScriptExecutionOutput>;
  saveWorkspace: (data: unknown) => Promise<boolean>;
  loadWorkspace: () => Promise<unknown | null>;
  getAiProvider: () => Promise<AiProviderStatus>;
  configureAiProvider: (settings: AiProviderSettings) => Promise<AiProviderStatus>;
  diagnose: (input: DiagnosisInput) => Promise<ApiDiagnosis>;
  aiBuildRequest: (prompt: string, context?: string) => Promise<GeneratedRequestDraft>;
  aiGenerateTests: (input: DiagnosisInput) => Promise<GeneratedTestsDraft>;
  aiGenerateMockData: (prompt: string, format: "json" | "csv") => Promise<string>;
  aiSecurityAudit: (input: DiagnosisInput) => Promise<SecurityFinding[]>;
  aiExplainDiff: (diffSummary: string) => Promise<string>;
  aiGenerateDocs: (input: DiagnosisInput) => Promise<string>;
  aiChat: (messages: AiChatMessage[], context?: string) => Promise<string>;
  getRequestAuthStatus: (requestId: string) => Promise<RequestAuthStatus>;
  setRequestAuth: (requestId: string, auth: RequestAuthInput) => Promise<RequestAuthStatus>;
  clearRequestAuth: (requestId: string) => Promise<void>;
  startOAuth2Flow: (input: OAuth2FlowInput) => Promise<OAuth2TokenResult>;
  setEnvironmentSecret: (environmentId: string, key: string, value: string) => Promise<void>;
  removeEnvironmentSecret: (environmentId: string, key: string) => Promise<void>;
  cookies: {
    list: () => Promise<CookieEntry[]>;
    set: (cookie: CookieEntry) => Promise<CookieEntry[]>;
    remove: (domain: string, name: string, path: string) => Promise<CookieEntry[]>;
    clear: () => Promise<void>;
  };
  ws: {
    connect: (sessionId: string, url: string, headers?: Record<string, string>, protocols?: string[]) => Promise<void>;
    send: (sessionId: string, data: string) => Promise<void>;
    disconnect: (sessionId: string) => Promise<void>;
    onEvent: (cb: (event: { sessionId: string; type: "open" | "message" | "close" | "error"; data?: string; timestamp: string }) => void) => () => void;
  };
  sse: {
    connect: (sessionId: string, url: string, headers?: Record<string, string>) => Promise<void>;
    disconnect: (sessionId: string) => Promise<void>;
    onEvent: (cb: (event: { sessionId: string; type: "open" | "event" | "close" | "error"; event?: string; data?: string; eventId?: string; timestamp: string }) => void) => () => void;
  };
  mock: {
    start: (port: number, routes: MockRoute[]) => Promise<MockServerStatus>;
    stop: () => Promise<MockServerStatus>;
    updateRoutes: (routes: MockRoute[]) => Promise<MockServerStatus>;
    status: () => Promise<MockServerStatus>;
  };
  git: GitBridge;
  cloud: CloudBridge;
}

declare global {
  interface Window {
    apiPilot?: DesktopBridge;
  }
}
