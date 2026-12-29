import { contextBridge, ipcRenderer } from "electron";
import type {
  AiChatMessage,
  AiProviderSettings,
  CloudBridge,
  CookieEntry,
  DesktopBridge,
  DiagnosisInput,
  ExecuteInput,
  MockRoute,
  OAuth2FlowInput,
  RequestAuthInput,
  ScriptExecutionInput,
} from "../../../packages/request-core/types";

const cloud: CloudBridge = {
  getCloudSession: () => ipcRenderer.invoke("cloud:session:get"),
  cloudLogin: (input) => ipcRenderer.invoke("cloud:login", input),
  cloudLogout: () => ipcRenderer.invoke("cloud:logout"),
  cloudListWorkspaces: () => ipcRenderer.invoke("cloud:workspaces:list"),
  cloudCreateWorkspace: (name) => ipcRenderer.invoke("cloud:workspaces:create", name),
  cloudListProjects: (workspaceId) => ipcRenderer.invoke("cloud:projects:list", workspaceId),
  cloudCreateProject: (workspaceId, name) => ipcRenderer.invoke("cloud:projects:create", workspaceId, name),
  cloudListCollections: (projectId) => ipcRenderer.invoke("cloud:collections:list", projectId),
  cloudCreateCollection: (projectId, name) => ipcRenderer.invoke("cloud:collections:create", projectId, name),
  cloudListRequests: (collectionId) => ipcRenderer.invoke("cloud:requests:list", collectionId),
  cloudSyncRequest: (collectionId, request) => ipcRenderer.invoke("cloud:requests:sync", collectionId, request),
  cloudListMembers: (workspaceId) => ipcRenderer.invoke("cloud:members:list", workspaceId),
  cloudInviteMember: (workspaceId, email, role) => ipcRenderer.invoke("cloud:members:invite", workspaceId, email, role),
  cloudListInvitations: (workspaceId) => ipcRenderer.invoke("cloud:invitations:list", workspaceId),
  cloudRevokeInvitation: (workspaceId, inviteId) => ipcRenderer.invoke("cloud:invitations:revoke", workspaceId, inviteId),
  cloudUpdateMemberRole: (workspaceId, userId, role) => ipcRenderer.invoke("cloud:members:role", workspaceId, userId, role),
  cloudRemoveMember: (workspaceId, userId) => ipcRenderer.invoke("cloud:members:remove", workspaceId, userId),
  cloudListAuditLogs: (workspaceId) => ipcRenderer.invoke("cloud:audit:list", workspaceId),
};

const bridge: DesktopBridge = {
  executeRequest: (input: ExecuteInput) => ipcRenderer.invoke("request:execute", input),
  cancelRequest: (requestId?: string) => ipcRenderer.invoke("request:cancel", requestId),
  pickFile: () => ipcRenderer.invoke("dialog:pickFile"),
  runScript: (input: ScriptExecutionInput) => ipcRenderer.invoke("script:run", input),
  saveWorkspace: (data: unknown) => ipcRenderer.invoke("workspace:save", data),
  loadWorkspace: () => ipcRenderer.invoke("workspace:load"),
  getAiProvider: () => ipcRenderer.invoke("ai:provider:get"),
  configureAiProvider: (settings: AiProviderSettings) => ipcRenderer.invoke("ai:provider:configure", settings),
  diagnose: (input: DiagnosisInput) => ipcRenderer.invoke("ai:diagnose", input),
  aiBuildRequest: (prompt: string, context?: string) => ipcRenderer.invoke("ai:build-request", prompt, context),
  aiGenerateTests: (input: DiagnosisInput) => ipcRenderer.invoke("ai:generate-tests", input),
  aiGenerateMockData: (prompt: string, format: "json" | "csv") => ipcRenderer.invoke("ai:generate-mock-data", prompt, format),
  aiSecurityAudit: (input: DiagnosisInput) => ipcRenderer.invoke("ai:security-audit", input),
  aiExplainDiff: (diffSummary: string) => ipcRenderer.invoke("ai:explain-diff", diffSummary),
  aiGenerateDocs: (input: DiagnosisInput) => ipcRenderer.invoke("ai:generate-docs", input),
  aiChat: (messages: AiChatMessage[], context?: string) => ipcRenderer.invoke("ai:chat", messages, context),
  getRequestAuthStatus: (requestId) => ipcRenderer.invoke("vault:request:get", requestId),
  setRequestAuth: (requestId, auth: RequestAuthInput) => ipcRenderer.invoke("vault:request:set", requestId, auth),
  clearRequestAuth: (requestId) => ipcRenderer.invoke("vault:request:clear", requestId),
  startOAuth2Flow: (input: OAuth2FlowInput) => ipcRenderer.invoke("vault:oauth2:flow", input),
  setEnvironmentSecret: (environmentId, key, value) => ipcRenderer.invoke("vault:environment:set", environmentId, key, value),
  removeEnvironmentSecret: (environmentId, key) => ipcRenderer.invoke("vault:environment:remove", environmentId, key),
  cookies: {
    list: () => ipcRenderer.invoke("cookies:list"),
    set: (cookie: CookieEntry) => ipcRenderer.invoke("cookies:set", cookie),
    remove: (domain: string, name: string, path: string) => ipcRenderer.invoke("cookies:remove", domain, name, path),
    clear: () => ipcRenderer.invoke("cookies:clear"),
  },
  ws: {
    connect: (sessionId, url, headers, protocols) => ipcRenderer.invoke("ws:connect", sessionId, url, headers, protocols),
    send: (sessionId, data) => ipcRenderer.invoke("ws:send", sessionId, data),
    disconnect: (sessionId) => ipcRenderer.invoke("ws:disconnect", sessionId),
    onEvent: (cb) => {
      const listener = (_e: Electron.IpcRendererEvent, payload: Parameters<typeof cb>[0]) => cb(payload);
      ipcRenderer.on("ws:event", listener);
      return () => ipcRenderer.removeListener("ws:event", listener);
    },
  },
  sse: {
    connect: (sessionId, url, headers) => ipcRenderer.invoke("sse:connect", sessionId, url, headers),
    disconnect: (sessionId) => ipcRenderer.invoke("sse:disconnect", sessionId),
    onEvent: (cb) => {
      const listener = (_e: Electron.IpcRendererEvent, payload: Parameters<typeof cb>[0]) => cb(payload);
      ipcRenderer.on("sse:event", listener);
      return () => ipcRenderer.removeListener("sse:event", listener);
    },
  },
  mock: {
    start: (port: number, routes: MockRoute[]) => ipcRenderer.invoke("mock:start", port, routes),
    stop: () => ipcRenderer.invoke("mock:stop"),
    updateRoutes: (routes: MockRoute[]) => ipcRenderer.invoke("mock:updateRoutes", routes),
    status: () => ipcRenderer.invoke("mock:status"),
  },
  git: {
    chooseRepository: () => ipcRenderer.invoke("git:choose"),
    status: () => ipcRenderer.invoke("git:status"),
    initialize: () => ipcRenderer.invoke("git:init"),
    commit: (message) => ipcRenderer.invoke("git:commit", message),
    pull: () => ipcRenderer.invoke("git:pull"),
    push: () => ipcRenderer.invoke("git:push"),
  },
  cloud,
};

contextBridge.exposeInMainWorld("apiPilot", bridge);
