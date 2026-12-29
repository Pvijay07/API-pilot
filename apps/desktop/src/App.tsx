import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowDownToLine,
  BookOpen,
  Braces,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Clock3,
  Code2,
  Cloud,
  ClipboardPaste,
  Cookie,
  FileDown,
  FileUp,
  Copy,
  Folder,
  FolderOpen,
  GitCompare,
  Globe2,
  GitBranch,
  History,
  Layers3,
  ListChecks,
  LockKeyhole,
  LogOut,
  Moon,
  Plus,
  Radio,
  Settings2,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  TerminalSquare,
  Trash2,
  UserPlus,
  Users,
  X,
  Zap,
} from "lucide-react";
import { evaluateAssertions } from "../../../packages/request-core/assertions";
import { createRedactedDiagnosisInput } from "../../../packages/request-core/redaction";
import { parseCurlCommand, type ParsedCurl } from "../../../packages/request-core/curl";
import { exportOpenApi } from "../../../packages/request-core/openapi";
import { exportBrunoRequest, exportPostmanCollection, importAnyFormat } from "../../../packages/request-core/importers";
import { CommandPalette, type PaletteAction } from "./components/CommandPalette";
import { CodeSnippetModal } from "./components/CodeSnippetModal";
import { CookieManagerModal } from "./components/CookieManagerModal";
import { MockServerModal } from "./components/MockServerModal";
import { DiffViewerModal } from "./components/DiffViewerModal";
import { DocsModal } from "./components/DocsModal";
import { ProtocolModal } from "./components/ProtocolModal";
import { SuiteRunnerModal } from "./components/SuiteRunnerModal";
import { AiCopilotDrawer } from "./components/AiCopilotDrawer";
import { TeamManagementModal } from "./components/TeamManagementModal";
import type {
  ApiRequest,
  ApiResponse,
  ApiDiagnosis,
  AiProviderStatus,
  ConsoleLogEntry,
  DiagnosisInput,
  Assertion,
  AssertionResult,
  ExecuteInput,
  GeneratedRequestDraft,
  GeneratedTestsDraft,
  HttpMethod,
  KeyValuePair,
  MockRoute,
  RequestAuthInput,
  RequestAuthStatus,
  RequestAuthType,
  CloudItem,
  CloudSession,
  GitStatus,
} from "../../../packages/request-core/types";

type Environment = { id: string; name: string; values: Record<string, string>; secretKeys?: string[] };
type WorkspaceData = {
  requests: ApiRequest[];
  collections?: string[];
  assertions: Assertion[];
  assertionsByRequest?: Record<string, Assertion[]>;
  environments: Environment[];
  activeRequestId: string;
  activeEnvironmentId: string;
  history?: HistoryRun[];
  openTabIds?: string[];
  mockRoutes?: MockRoute[];
  globalVariables?: Record<string, string>;
};
type HistoryRun = { id: string; name: string; method: HttpMethod; url: string; status: number; duration: number; time: string; bodyPreview: string; bodyEncoding?: "utf8" | "base64"; contentType?: string; assertionResults: AssertionResult[] };
const uid = () => Math.random().toString(36).slice(2, 9);
const starterRequest: ApiRequest = {
  id: "req-users",
  name: "Get users",
  collectionName: "My API collection",
  method: "GET",
  url: "https://jsonplaceholder.typicode.com/users",
  headers: [],
  body: "",
  bodyType: "none",
};
const starterAssertions: Assertion[] = [
  {
    id: "assert-status",
    name: "Status is 200",
    type: "status",
    operator: "equals",
    expected: 200,
    enabled: true,
  },
  {
    id: "assert-id",
    name: "First user has an id",
    type: "json_path",
    path: "$[0].id",
    operator: "exists",
    enabled: true,
  },
  {
    id: "assert-email",
    name: "First user has an email",
    type: "json_path",
    path: "$[0].email",
    operator: "exists",
    enabled: true,
  },
];
const starterEnvironment: Environment = {
  id: "env-default",
  name: "No environment",
  values: { baseUrl: "https://jsonplaceholder.typicode.com", userId: "1" },
};
const methods: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

function pair(key = "", value = ""): KeyValuePair {
  return { id: uid(), key, value, enabled: true };
}
function prettyJson(value: string) {
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

export default function App() {
  const [workspace, setWorkspace] = useState<WorkspaceData>({
    requests: [starterRequest],
    assertions: starterAssertions,
    assertionsByRequest: { [starterRequest.id]: starterAssertions },
    environments: [starterEnvironment],
    activeRequestId: starterRequest.id,
    activeEnvironmentId: starterEnvironment.id,
  });
  const [hydrated, setHydrated] = useState(false);
  const [activeNav, setActiveNav] = useState("Collections");
  const [activeCollectionName, setActiveCollectionName] = useState("My API collection");
  const [activeTab, setActiveTab] = useState("Params");
  const [responseTab, setResponseTab] = useState("Body");
  const [response, setResponse] = useState<ApiResponse | null>(null);
  const [assertionResults, setAssertionResults] = useState<AssertionResult[]>(
    [],
  );
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [showEnvironment, setShowEnvironment] = useState(false);
  const [showAssistant, setShowAssistant] = useState(false);
  const [aiProvider, setAiProvider] = useState<AiProviderStatus>({ configured: false });
  const [diagnosticSnapshot, setDiagnosticSnapshot] = useState<DiagnosisInput | null>(null);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [showPalette, setShowPalette] = useState(false);
  const [showCodeSnippet, setShowCodeSnippet] = useState(false);
  const [showCookies, setShowCookies] = useState(false);
  const [showMockServer, setShowMockServer] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [showDocs, setShowDocs] = useState(false);
  const [showProtocols, setShowProtocols] = useState(false);
  const [protocolMode, setProtocolMode] = useState<"ws" | "sse">("ws");
  const [consoleLogs, setConsoleLogs] = useState<ConsoleLogEntry[]>([]);
  const [showTeamModal, setShowTeamModal] = useState(false);
  const [teamTab, setTeamTab] = useState<"members" | "teams" | "audit" | "usage">("members");
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [showCloudPanel, setShowCloudPanel] = useState(false);
  const [cloudSession, setCloudSession] = useState<CloudSession>({ connected: false });
  const [cloudEmail, setCloudEmail] = useState("");
  const [cloudPassword, setCloudPassword] = useState("");
  const [cloudServerUrl, setCloudServerUrl] = useState("http://127.0.0.1:3001");
  const [cloudRegister, setCloudRegister] = useState(false);
  const [cloudWorkspaceName, setCloudWorkspaceName] = useState("My workspace");
  const [cloudWorkspaces, setCloudWorkspaces] = useState<CloudItem[]>([]);
  const [cloudProjects, setCloudProjects] = useState<CloudItem[]>([]);
  const [cloudCollections, setCloudCollections] = useState<CloudItem[]>([]);
  const [cloudWorkspaceId, setCloudWorkspaceId] = useState("");
  const [cloudProjectId, setCloudProjectId] = useState("");
  const [cloudCollectionId, setCloudCollectionId] = useState("");
  const [cloudWorkspaceDraft, setCloudWorkspaceDraft] = useState("");
  const [cloudProjectDraft, setCloudProjectDraft] = useState("");
  const [cloudCollectionDraft, setCloudCollectionDraft] = useState("");
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudError, setCloudError] = useState("");
  const [cloudNotice, setCloudNotice] = useState("");
  const [showCurlImport, setShowCurlImport] = useState(false);
  const [curlInput, setCurlInput] = useState("");
  const [parsedCurl, setParsedCurl] = useState<ParsedCurl | null>(null);
  const [curlError, setCurlError] = useState("");
  const openApiFileRef = useRef<HTMLInputElement>(null);
  const [openApiNotice, setOpenApiNotice] = useState("");
  const [openApiError, setOpenApiError] = useState("");
  const [showAuthPanel, setShowAuthPanel] = useState(false);
  const [requestAuthStatus, setRequestAuthStatus] = useState<RequestAuthStatus>({ configured: false, type: "none" });
  const [authFormType, setAuthFormType] = useState<Exclude<RequestAuthType, "none">>("bearer");
  const [authToken, setAuthToken] = useState("");
  const [authUsername, setAuthUsername] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authApiKeyName, setAuthApiKeyName] = useState("x-api-key");
  const [authApiKeyValue, setAuthApiKeyValue] = useState("");
  const [authApiKeyLocation, setAuthApiKeyLocation] = useState<"header" | "query">("header");
  const [oauthAccessToken, setOauthAccessToken] = useState("");
  const [environmentSecretDrafts, setEnvironmentSecretDrafts] = useState<Record<string, string>>({});
  const [showSuitePanel, setShowSuitePanel] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [gitStatus, setGitStatus] = useState<GitStatus | null>(null);
  const [gitBusy, setGitBusy] = useState(false);
  const [gitError, setGitError] = useState("");
  const [gitCommitMessage, setGitCommitMessage] = useState("");
  const [showGitPanel, setShowGitPanel] = useState(false);
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<HistoryRun[]>([]);

  useEffect(() => {
    window.apiPilot
      ?.loadWorkspace()
      .then((saved) => {
        if (saved && typeof saved === "object") {
          const data = saved as WorkspaceData;
          const normalizedRequests = (data.requests?.length ? data.requests : [starterRequest]).map((item) => ({ ...item, collectionName: item.collectionName || "My API collection" }));
          const collectionNames = data.collections?.length ? data.collections : [...new Set(normalizedRequests.map((item) => item.collectionName!))];
          const byRequest = data.assertionsByRequest ?? Object.fromEntries(normalizedRequests.map((item) => [item.id, data.assertions ?? []]));
          setWorkspace({ ...data, requests: normalizedRequests, collections: collectionNames, environments: data.environments?.length ? data.environments : [starterEnvironment], assertionsByRequest: byRequest });
          setActiveCollectionName(normalizedRequests.find((item) => item.id === data.activeRequestId)?.collectionName ?? collectionNames[0] ?? "My API collection");
          setHistory(data.history ?? []);
        }
      })
      .catch(() => undefined)
      .finally(() => setHydrated(true));
    if (!window.apiPilot) setHydrated(true);
  }, []);
  useEffect(() => {
    window.apiPilot?.cloud.getCloudSession().then((session) => {
      setCloudSession(session);
      if (session.serverUrl) setCloudServerUrl(session.serverUrl);
      if (session.email) setCloudEmail(session.email);
    }).catch(() => undefined);
  }, []);
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);
  useEffect(() => {
    window.apiPilot?.getAiProvider().then((status) => {
      setAiProvider(status);
    }).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (hydrated)
      window.apiPilot?.saveWorkspace({ ...workspace, history }).catch(() => undefined);
  }, [workspace, history, hydrated]);
  const request =
    workspace.requests.find((item) => item.id === workspace.activeRequestId) ??
    workspace.requests[0] ??
    starterRequest;
  const queryParams = request.queryParams ?? [];
  const environment =
    workspace.environments.find(
      (item) => item.id === workspace.activeEnvironmentId,
    ) ??
    workspace.environments[0] ??
    starterEnvironment;
  const assertions = workspace.assertionsByRequest?.[request.id] ?? workspace.assertions;
  const enabledAssertions = assertions.filter((item) => item.enabled);
  const passed = assertionResults.filter((item) => item.passed).length;
  const displayedBody = useMemo(
    () => (response ? prettyJson(response.body) : ""),
    [response],
  );
  useEffect(() => {
    setAuthToken(""); setAuthUsername(""); setAuthPassword("");
    window.apiPilot?.getRequestAuthStatus(request.id).then((status) => { setRequestAuthStatus(status); if (status.type !== "none") setAuthFormType(status.type); }).catch(() => setRequestAuthStatus({ configured: false, type: "none" }));
  }, [request.id]);
  function setQueryParams(next: KeyValuePair[] | ((current: KeyValuePair[]) => KeyValuePair[])) {
    updateRequest({ queryParams: typeof next === "function" ? next(queryParams) : next });
  }
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        void sendRequest();
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setShowPalette((v) => !v);
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (hydrated) void window.apiPilot?.saveWorkspace({ ...workspace, history });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [workspace, request, environment, queryParams, assertions, history, hydrated]);

  function updateRequest(patch: Partial<ApiRequest>) {
    setWorkspace((current) => ({
      ...current,
      requests: current.requests.map((item) =>
        item.id === request.id ? { ...item, ...patch } : item,
      ),
    }));
  }
  async function applyCurlImport() {
    if (!parsedCurl) return;
    const headers = [...parsedCurl.headers];
    const authorizationIndex = headers.findIndex((item) => item.key.toLowerCase() === "authorization");
    const authorization = authorizationIndex >= 0 ? headers.splice(authorizationIndex, 1)[0].value.trim() : "";
    let importedAuth: RequestAuthInput | null = parsedCurl.basicAuth ?? null;
    if (!importedAuth && /^Bearer\s+/i.test(authorization)) importedAuth = { type: "bearer", token: authorization.replace(/^Bearer\s+/i, "") };
    if (!importedAuth && /^Basic\s+/i.test(authorization)) {
      try {
        const decoded = new TextDecoder().decode(Uint8Array.from(atob(authorization.replace(/^Basic\s+/i, "").trim()), (character) => character.charCodeAt(0)));
        const separator = decoded.indexOf(":");
        if (separator >= 0) importedAuth = { type: "basic", username: decoded.slice(0, separator), password: decoded.slice(separator + 1) };
        else headers.push({ id: uid(), key: "Authorization", value: authorization, enabled: true });
      } catch { headers.push({ id: uid(), key: "Authorization", value: authorization, enabled: true }); }
    }
    if (authorization && !importedAuth && !headers.some((item) => item.key.toLowerCase() === "authorization")) headers.push({ id: uid(), key: "Authorization", value: authorization, enabled: true });
    updateRequest({ method: parsedCurl.method, url: parsedCurl.url, queryParams: parsedCurl.queryParams, headers, body: parsedCurl.body, bodyType: parsedCurl.bodyType, formData: parsedCurl.formData });
    if (importedAuth && window.confirm("This cURL contains authentication. Save it in the encrypted local credential vault?")) {
      try {
        await window.apiPilot?.setRequestAuth(request.id, importedAuth);
        setRequestAuthStatus({ configured: true, type: importedAuth.type });
      } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save imported authentication"); }
    }
    setResponse(null); setAssertionResults([]); setShowCurlImport(false); setCurlInput(""); setParsedCurl(null);
  }
  async function importOpenApiFile(file: File) {
    setOpenApiError(""); setOpenApiNotice("");
    try {
      const parsed = importAnyFormat(await file.text());
      const nextEnvironment: Environment = { id: uid(), name: `${parsed.collectionName} env`, values: parsed.variables };
      const importedRequests = parsed.requests.map((item) => ({ ...item, collectionName: parsed.collectionName }));
      setWorkspace((current) => ({
        ...current,
        requests: [...current.requests, ...importedRequests],
        collections: [...new Set([...(current.collections ?? []), parsed.collectionName])],
        environments: Object.keys(parsed.variables).length ? [...current.environments.filter((item) => item.name !== "No environment"), nextEnvironment] : current.environments,
        activeRequestId: importedRequests[0].id,
        activeEnvironmentId: Object.keys(parsed.variables).length ? nextEnvironment.id : current.activeEnvironmentId,
      }));
      setActiveCollectionName(parsed.collectionName);
      setOpenApiNotice(`Imported ${parsed.requests.length} requests (${parsed.format})${parsed.warnings.length ? ` · ${parsed.warnings.length} warning(s)` : ""}`);
      if (parsed.warnings.length) setError(parsed.warnings.join("\n"));
    } catch (cause) { setOpenApiError(cause instanceof Error ? cause.message : "Could not import API file"); }
  }
  function downloadOpenApi() {
    const publicEnvironment = Object.fromEntries(Object.entries(environment.values).filter(([key]) => !environment.secretKeys?.includes(key)));
    const openApiDocument = exportOpenApi(workspace.requests, publicEnvironment);
    const blob = new Blob([JSON.stringify(openApiDocument, null, 2)], { type: "application/json" });
    const href = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = href; anchor.download = "api-pilot-openapi.json"; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
  function downloadPostman() {
    const publicEnvironment = Object.fromEntries(Object.entries(environment.values).filter(([key]) => !environment.secretKeys?.includes(key)));
    const colRequests = workspace.requests.filter((r) => (r.collectionName ?? "My API collection") === activeCollectionName);
    const doc = exportPostmanCollection(activeCollectionName, colRequests, publicEnvironment);
    const blob = new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" });
    const href = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = href; anchor.download = `${activeCollectionName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "collection"}.postman_collection.json`; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
  function downloadBruno() {
    const bru = exportBrunoRequest(request);
    const blob = new Blob([bru], { type: "text/plain" });
    const href = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = href; anchor.download = `${request.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "request"}.bru`; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
  function updateAssertion(id: string, patch: Partial<Assertion>) {
    setWorkspace((current) => ({
      ...current,
      assertionsByRequest: {
        ...current.assertionsByRequest,
        [request.id]: assertions.map((item) => item.id === id ? { ...item, ...patch } : item),
      },
    }));
  }
  function addRequest(collectionName = activeCollectionName) {
    const item: ApiRequest = {
      id: uid(),
      name: "New request",
      collectionName,
      method: "GET",
      url: "https://",
      headers: [],
      body: "",
      bodyType: "none",
    };
    setWorkspace((current) => ({
      ...current,
      requests: [...current.requests, item],
      activeRequestId: item.id,
    }));
    setResponse(null);
    setAssertionResults([]);
  }
  function addLocalCollection() {
    const name = window.prompt("Collection name", "New collection");
    if (!name?.trim()) return;
    const collectionName = name.trim();
    setWorkspace((current) => ({ ...current, collections: [...new Set([...(current.collections ?? []), collectionName])] }));
    setActiveCollectionName(collectionName);
  }
  async function runGit(action: "choose" | "status" | "init" | "commit" | "pull" | "push") {
    if (!window.apiPilot) { setGitError("Git controls are available in the desktop app."); return; }
    setGitBusy(true); setGitError("");
    try {
      const result = action === "choose" ? await window.apiPilot.git.chooseRepository()
        : action === "init" ? await window.apiPilot.git.initialize()
        : action === "commit" ? await window.apiPilot.git.commit(gitCommitMessage)
        : action === "pull" ? await window.apiPilot.git.pull()
        : action === "push" ? await window.apiPilot.git.push()
        : await window.apiPilot.git.status();
      if (result) setGitStatus(result);
      if (action === "commit") setGitCommitMessage("");
    } catch (cause) { setGitError(cause instanceof Error ? cause.message : "Git operation failed"); }
    finally { setGitBusy(false); }
  }
  function moveRequestToCollection(requestId: string, collectionName: string) {
    setWorkspace((current) => ({ ...current, requests: current.requests.map((item) => item.id === requestId ? { ...item, collectionName } : item), collections: [...new Set([...(current.collections ?? []), collectionName])] }));
  }
  function addEnvironment() {
    const name = window.prompt("Environment name", "Development");
    if (!name?.trim()) return;
    const next: Environment = {
      id: uid(),
      name: name.trim(),
      values: { baseUrl: "http://localhost:3000", userId: "1" },
      secretKeys: [],
    };
    setWorkspace((current) => ({
      ...current,
      environments: [
        ...current.environments.filter((env) => env.name !== "No environment"),
        next,
      ],
      activeEnvironmentId: next.id,
    }));
  }
  function addAssertion() {
    const item: Assertion = {
      id: uid(),
      name: "New assertion",
      type: "json_path",
      path: "$.data.id",
      operator: "exists",
      enabled: true,
    };
    setWorkspace((current) => ({
      ...current,
      assertionsByRequest: { ...current.assertionsByRequest, [request.id]: [...assertions, item] },
    }));
  }
  function updatePair(
    collection: KeyValuePair[],
    id: string,
    patch: Partial<KeyValuePair>,
    update: (next: KeyValuePair[]) => void,
  ) {
    update(
      collection.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }
  function resolvedUrl(source: ApiRequest = request) {
    const substitute = (text: string) =>
      text.replace(
        /\{\{\s*([^{}]+?)\s*\}\}/g,
        (match, key: string) => environment.secretKeys?.includes(key) ? match : environment.values[key] ?? match,
      );
    const url = substitute(source.url);
    try {
      const parsed = new URL(url);
      (source.queryParams ?? [])
        .filter((item) => item.enabled && item.key)
        .forEach((item) =>
          parsed.searchParams.append(substitute(item.key), substitute(item.value)),
        );
      return parsed.toString();
    } catch {
      return url;
    }
  }
  async function sendRequest() {
    setIsSending(true);
    setError("");
    setResponse(null);
    setAssertionResults([]);
    const collectedLogs: ConsoleLogEntry[] = [];
    try {
      if (!window.apiPilot)
        throw new Error(
          "Run this app in its Electron desktop shell to send local requests.",
        );
      let reqState = {
        method: request.method,
        url: request.url,
        headers: request.headers,
        queryParams,
        body: request.body,
        bodyType: request.bodyType,
      };
      const publicEnv = Object.fromEntries(Object.entries(environment.values).filter(([key]) => !environment.secretKeys?.includes(key)));
      if (request.preRequestScript?.trim()) {
        const pre = await window.apiPilot.runScript({
          phase: "pre",
          script: request.preRequestScript,
          request: reqState,
          environment: publicEnv,
          collectionVariables: {},
          globalVariables: workspace.globalVariables ?? {},
        });
        reqState = pre.request;
        collectedLogs.push(...pre.consoleLogs);
        Object.entries(pre.environmentUpdates).forEach(([k, v]) => {
          if (v === null) delete publicEnv[k];
          else publicEnv[k] = v;
        });
      }
      const input: ExecuteInput = {
        requestId: request.id,
        method: reqState.method,
        url: reqState.url,
        headers: reqState.headers,
        body: reqState.body,
        bodyType: reqState.bodyType,
        formData: request.formData,
        graphql: request.graphql,
        settings: request.settings,
        environment: publicEnv,
        globalVariables: workspace.globalVariables ?? {},
        environmentId: environment.id,
        queryParams: reqState.queryParams,
        timeoutMs: request.settings?.timeoutMs ?? 15000,
      };
      const result = await window.apiPilot.executeRequest(input);
      collectedLogs.push(...(result.consoleLogs ?? []));
      setResponse(result);
      let results = evaluateAssertions(result, assertions);
      if (request.postResponseScript?.trim()) {
        const post = await window.apiPilot.runScript({
          phase: "post",
          script: request.postResponseScript,
          request: reqState,
          response: { status: result.status, statusText: result.statusText, headers: result.headers, body: result.body, durationMs: result.durationMs, sizeBytes: result.sizeBytes },
          environment: publicEnv,
          collectionVariables: {},
          globalVariables: workspace.globalVariables ?? {},
        });
        results = [...results, ...post.assertions];
        collectedLogs.push(...post.consoleLogs);
        if (Object.keys(post.environmentUpdates).length) {
          setWorkspace((current) => ({
            ...current,
            environments: current.environments.map((env) => {
              if (env.id !== environment.id) return env;
              const nextValues = { ...env.values };
              for (const [k, v] of Object.entries(post.environmentUpdates)) {
                if (v === null) delete nextValues[k];
                else nextValues[k] = v;
              }
              return { ...env, values: nextValues };
            }),
          }));
        }
      }
      setConsoleLogs(collectedLogs);
      setAssertionResults(results);
      const safeSnapshot = createRedactedDiagnosisInput({ ...request, url: resolvedUrl() }, result, results);
      setHistory((current) => [{ id: uid(), name: request.name, method: request.method, url: safeSnapshot.urlTemplate, status: result.status, duration: result.durationMs, time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), bodyPreview: safeSnapshot.responsePreview.slice(0, 8000), bodyEncoding: result.bodyEncoding, contentType: result.contentType, assertionResults: results }, ...current].slice(0, 30));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Request failed");
      setConsoleLogs((prev) => [...prev, { id: uid(), level: "error", message: cause instanceof Error ? cause.message : "Request failed", timestamp: new Date().toISOString(), source: "system" }]);
    } finally {
      setIsSending(false);
    }
  }
  async function copyBody() {
    if (!response) return;
    await navigator.clipboard.writeText(displayedBody);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  }
  function downloadResponse() {
    if (!response) return;
    const contentType = response.contentType ?? "application/octet-stream";
    const href = response.bodyEncoding === "base64" ? `data:${contentType};base64,${response.body}` : URL.createObjectURL(new Blob([response.body], { type: contentType }));
    const anchor = document.createElement("a");
    anchor.href = href; anchor.download = `api-response${contentType.includes("json") ? ".json" : ".bin"}`; anchor.click();
    if (response.bodyEncoding !== "base64") window.setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
  function prepareDiagnosis() {
    if (!response) return;
    const snapshot = createRedactedDiagnosisInput({ ...request, url: resolvedUrl() }, response, assertionResults.filter((item) => !item.passed));
    setDiagnosticSnapshot(snapshot);
  }
  function applyAiRequestDraft(draft: GeneratedRequestDraft) {
    const newReq: ApiRequest = {
      id: uid(),
      name: draft.name,
      collectionName: activeCollectionName,
      method: draft.method,
      url: draft.url,
      queryParams: draft.queryParams.map((p) => pair(p.key, p.value)),
      headers: draft.headers.map((h) => pair(h.key, h.value)),
      bodyType: draft.bodyType,
      body: draft.body,
      description: draft.description,
    };
    setWorkspace((current) => ({
      ...current,
      requests: [...current.requests, newReq],
      activeRequestId: newReq.id,
    }));
    setResponse(null);
    setAssertionResults([]);
  }
  function applyAiTestsDraft(draft: GeneratedTestsDraft) {
    const nextAssertions: Assertion[] = draft.assertions.map((a) => ({
      id: uid(),
      name: a.name,
      type: a.type,
      path: a.path,
      operator: a.operator,
      expected: a.expected,
      enabled: true,
    }));
    setWorkspace((current) => ({
      ...current,
      requests: current.requests.map((r) => (r.id === request.id && draft.script ? { ...r, postResponseScript: draft.script } : r)),
      assertionsByRequest: { ...current.assertionsByRequest, [request.id]: [...assertions, ...nextAssertions] },
    }));
    setActiveTab("Tests");
  }
  function applyAiPatch(patch: NonNullable<ApiDiagnosis["proposedPatch"]>) {
    updateRequest({
      ...(patch.url ? { url: patch.url } : {}),
      ...(patch.method ? { method: patch.method } : {}),
      ...(patch.body !== undefined ? { body: patch.body } : {}),
      ...(patch.headers ? { headers: patch.headers.map((h) => pair(h.key, h.value)) } : {}),
    });
  }
  function saveResponseAsExample() {
    if (!response) return;
    const name = window.prompt("Example name", `${response.status} ${response.statusText || "Response"}`);
    if (!name?.trim()) return;
    const example = {
      id: uid(),
      name: name.trim(),
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
      body: response.body,
      contentType: response.contentType,
      createdAt: new Date().toISOString(),
    };
    updateRequest({ examples: [...(request.examples ?? []), example] });
    // Also offer as mock route automatically
    const pathMatch = (() => { try { return new URL(resolvedUrl()).pathname; } catch { return "/"; } })();
    const route: MockRoute = { id: uid(), method: request.method, path: pathMatch, status: response.status, headers: { "content-type": response.contentType ?? "application/json" }, body: response.body, enabled: true };
    setWorkspace((current) => ({ ...current, mockRoutes: [...(current.mockRoutes ?? []), route] }));
    setOpenApiNotice(`Saved example "${example.name}" & added mock route ${request.method} ${pathMatch}`);
  }
  async function saveRequestAuth() {
    if (!window.apiPilot) return;
    const input: RequestAuthInput = authFormType === "bearer" ? { type: "bearer", token: authToken }
      : authFormType === "basic" ? { type: "basic", username: authUsername, password: authPassword }
      : authFormType === "api_key" ? { type: "api_key", key: authApiKeyName, value: authApiKeyValue, addTo: authApiKeyLocation }
      : { type: "oauth2", accessToken: oauthAccessToken };
    try {
      const status = await window.apiPilot.setRequestAuth(request.id, input);
      setRequestAuthStatus(status); updateRequest({ authType: authFormType }); setAuthToken(""); setAuthPassword(""); setAuthApiKeyValue(""); setOauthAccessToken(""); setShowAuthPanel(false); setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save credentials"); }
  }
  async function clearRequestAuth() {
    await window.apiPilot?.clearRequestAuth(request.id);
    setRequestAuthStatus({ configured: false, type: "none" }); updateRequest({ authType: "none" }); setShowAuthPanel(false);
  }
  async function loadCloudWorkspaces() {
    const items = await window.apiPilot!.cloud.cloudListWorkspaces();
    setCloudWorkspaces(items);
    setCloudWorkspaceId((current) => items.some((item) => item.id === current) ? current : items[0]?.id ?? "");
  }
  async function cloudConnect() {
    if (!window.apiPilot) return;
    setCloudBusy(true); setCloudError("");
    try {
      const session = await window.apiPilot.cloud.cloudLogin({ serverUrl: cloudServerUrl, email: cloudEmail, password: cloudPassword, register: cloudRegister, workspaceName: cloudWorkspaceName });
      setCloudSession(session); setCloudPassword(""); await loadCloudWorkspaces();
    } catch (cause) { setCloudError(cause instanceof Error ? cause.message : "Could not connect to the API"); }
    finally { setCloudBusy(false); }
  }
  async function cloudSignOut() {
    await window.apiPilot?.cloud.cloudLogout();
    setCloudSession({ connected: false }); setCloudWorkspaces([]); setCloudProjects([]); setCloudCollections([]); setCloudWorkspaceId(""); setCloudProjectId(""); setCloudCollectionId("");
  }
  async function cloudCreate(kind: "workspace" | "project" | "collection", draft: string) {
    if (!draft.trim() || !window.apiPilot) return;
    setCloudBusy(true); setCloudError("");
    try {
      if (kind === "workspace") { const item = await window.apiPilot.cloud.cloudCreateWorkspace(draft.trim()); await loadCloudWorkspaces(); setCloudWorkspaceId(item.id); setCloudWorkspaceDraft(""); }
      if (kind === "project") { const item = await window.apiPilot.cloud.cloudCreateProject(cloudWorkspaceId, draft.trim()); setCloudProjects((items) => [...items, item]); setCloudProjectId(item.id); setCloudProjectDraft(""); }
      if (kind === "collection") { const item = await window.apiPilot.cloud.cloudCreateCollection(cloudProjectId, draft.trim()); setCloudCollections((items) => [...items, item]); setCloudCollectionId(item.id); setCloudCollectionDraft(""); }
      setCloudNotice("");
    } catch (cause) { setCloudError(cause instanceof Error ? cause.message : "Could not create item"); }
    finally { setCloudBusy(false); }
  }
  async function cloudSyncCurrentRequest() {
    if (!window.apiPilot || !cloudCollectionId) return;
    setCloudBusy(true); setCloudError(""); setCloudNotice("");
    try {
      const result = await window.apiPilot.cloud.cloudSyncRequest(cloudCollectionId, {
        name: request.name,
        method: request.method,
        url: resolvedUrl(),
        config: { headers: request.headers, body: request.body, bodyType: request.bodyType, formData: request.formData ?? [], queryParams, assertions },
      });
      setCloudNotice(`Synced “${result.name}” · version ${String((result as CloudItem & { version?: number }).version ?? 1)}`);
    } catch (cause) { setCloudError(cause instanceof Error ? cause.message : "Request sync failed"); }
    finally { setCloudBusy(false); }
  }
  useEffect(() => {
    if (!showCloudPanel || !cloudSession.connected || !cloudWorkspaceId || !window.apiPilot) { setCloudProjects([]); return; }
    window.apiPilot.cloud.cloudListProjects(cloudWorkspaceId).then((items) => { setCloudProjects(items); setCloudProjectId((current) => items.some((item) => item.id === current) ? current : items[0]?.id ?? ""); }).catch((cause) => setCloudError(cause instanceof Error ? cause.message : "Could not load projects"));
  }, [showCloudPanel, cloudSession.connected, cloudWorkspaceId]);
  useEffect(() => {
    if (!showCloudPanel || !cloudProjectId || !window.apiPilot) { setCloudCollections([]); return; }
    window.apiPilot.cloud.cloudListCollections(cloudProjectId).then((items) => { setCloudCollections(items); setCloudCollectionId((current) => items.some((item) => item.id === current) ? current : items[0]?.id ?? ""); }).catch((cause) => setCloudError(cause instanceof Error ? cause.message : "Could not load collections"));
  }, [showCloudPanel, cloudProjectId]);
  useEffect(() => {
    if (!showCurlImport || !curlInput.trim()) { setParsedCurl(null); setCurlError(""); return; }
    try { setParsedCurl(parseCurlCommand(curlInput)); setCurlError(""); }
    catch (cause) { setParsedCurl(null); setCurlError(cause instanceof Error ? cause.message : "Could not parse cURL command"); }
  }, [showCurlImport, curlInput]);

  const navItems = [
    { label: "Collections", icon: FolderOpen },
    { label: "Environments", icon: Globe2 },
    { label: "History", icon: History },
    { label: "Git", icon: GitBranch },
    { label: "Test suites", icon: ListChecks },
  ];
  const visibleRequests = workspace.requests.filter((item) =>
    item.name.toLowerCase().includes(search.toLowerCase()),
  );
  const localCollections = workspace.collections?.length ? workspace.collections : ["My API collection"];
  const paletteActions: PaletteAction[] = [
    { id: "new-req", label: "New request", group: "Actions", onSelect: () => addRequest() },
    { id: "code", label: "Generate code snippet (10 languages)", group: "Tools", onSelect: () => setShowCodeSnippet(true) },
    { id: "cookies", label: "Open Cookie Jar", group: "Tools", onSelect: () => setShowCookies(true) },
    { id: "mock", label: "Open Local Mock Server", group: "Tools", onSelect: () => setShowMockServer(true) },
    { id: "ws", label: "Open WebSocket client", group: "Protocols", onSelect: () => { setProtocolMode("ws"); setShowProtocols(true); } },
    { id: "sse", label: "Open SSE stream viewer", group: "Protocols", onSelect: () => { setProtocolMode("sse"); setShowProtocols(true); } },
    { id: "docs", label: "Generate API Documentation", group: "Tools", onSelect: () => setShowDocs(true) },
    { id: "diff", label: "Compare response diff", group: "Tools", onSelect: () => setShowDiff(true) },
    { id: "suite", label: "Run Collection Test Suite v2", group: "Actions", onSelect: () => setShowSuitePanel(true) },
    { id: "export-pm", label: "Export Postman v2.1 collection", group: "Export", onSelect: downloadPostman },
    { id: "export-bru", label: "Export current request (.bru)", group: "Export", onSelect: downloadBruno },
    { id: "ai-open", label: "Open AI Copilot Drawer", group: "AI", onSelect: () => setShowAssistant(true) },
    { id: "theme", label: `Switch to ${theme === "dark" ? "light" : "dark"} theme`, group: "Preferences", onSelect: () => setTheme((t) => (t === "dark" ? "light" : "dark")) },
  ];

  return (
    <div className="app-shell">
      <aside className="rail">
        <div className="brand-mark">
          <span className="brand-glyph">
            <Activity size={19} strokeWidth={2.4} />
          </span>
        </div>
        <div className="rail-separator" />
        {navItems.map(({ label, icon: Icon }) => (
          <button
            key={label}
            title={label}
            className={`rail-button ${activeNav === label ? "selected" : ""}`}
            onClick={() => setActiveNav(label)}
          >
            <Icon size={19} strokeWidth={1.8} />
          </button>
        ))}
        <div className="rail-spacer" />
        <button title="WebSocket & SSE" className="rail-button" onClick={() => setShowProtocols(true)}>
          <Radio size={18} />
        </button>
        <button title="Local Mock Server" className="rail-button" onClick={() => setShowMockServer(true)}>
          <Zap size={18} />
        </button>
        <button title="Cookie Jar" className="rail-button" onClick={() => setShowCookies(true)}>
          <Cookie size={18} />
        </button>
        <button title="API Docs" className="rail-button" onClick={() => setShowDocs(true)}>
          <BookOpen size={18} />
        </button>
        <button title="Toggle Light/Dark theme" className="rail-button" onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}>
          {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <button title="Command Palette (Ctrl+K)" className="rail-button" onClick={() => setShowPalette(true)}>
          <Settings2 size={18} />
        </button>
        <button className="avatar" title="Account and cloud workspace" onClick={() => { setShowCloudPanel(true); if (cloudSession.connected) void loadCloudWorkspaces(); }}>{cloudSession.email?.slice(0, 1).toUpperCase() ?? "VK"}</button>
      </aside>

      <aside className="sidebar">
        <div className="workspace-switcher">
          <button className="workspace-logo" title="Choose cloud workspace" onClick={() => { setShowCloudPanel(true); if (cloudSession.connected) void loadCloudWorkspaces(); }}>P</button>
          <div className="workspace-name">
            <strong>{cloudSession.connected ? cloudWorkspaces.find((item) => item.id === cloudWorkspaceId)?.name ?? "Cloud workspace" : "Personal workspace"}</strong>
            <span>{cloudSession.connected ? cloudSession.email : "Local · Free plan"}</span>
          </div>
          <button className="icon-button small" title="Switch or manage workspaces" onClick={() => { setShowCloudPanel(true); if (cloudSession.connected) void loadCloudWorkspaces(); }}><ChevronDown size={15} /></button>
        </div>
        <div className="sidebar-section-title">
          <span>WORKSPACE</span>
          <button className="icon-button small" onClick={addLocalCollection} title="Create collection">
            <Plus size={15} />
          </button>
        </div>
      <label className="collection-search"><Search size={13} /><input aria-label="Search requests" placeholder="Search requests" value={search} onChange={(event) => setSearch(event.target.value)} /><kbd>⌘ K</kbd></label>
        <button
          className={`side-nav-item ${activeNav === "Collections" ? "active" : ""}`}
          onClick={() => setActiveNav("Collections")}
        >
          <Layers3 size={16} />
          <span>Collections</span>
          <span className="nav-count">{workspace.requests.length}</span>
        </button>
        <div className="collection-tree">
          {localCollections.map((collectionName) => <div key={collectionName}>
            <div className="tree-folder-row" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const id = event.dataTransfer.getData("application/x-api-pilot-request"); if (id) moveRequestToCollection(id, collectionName); }}><button className={`tree-folder ${activeCollectionName === collectionName ? "active" : ""}`} onClick={() => setActiveCollectionName(collectionName)}><ChevronDown size={13} /><Folder size={15} /><span>{collectionName}</span></button><button className="inline-add visible" title={`New request in ${collectionName}`} onClick={() => addRequest(collectionName)}><Plus size={14} /></button></div>
            {visibleRequests.filter((item) => (item.collectionName ?? "My API collection") === collectionName).map((item) => <button key={item.id} draggable className={`request-tree-item ${item.id === request.id ? "active" : ""}`} onDragStart={(event) => { event.dataTransfer.setData("application/x-api-pilot-request", item.id); event.dataTransfer.effectAllowed = "move"; }} onClick={() => { setWorkspace((current) => ({ ...current, activeRequestId: item.id })); setActiveCollectionName(item.collectionName ?? "My API collection"); setResponse(null); setAssertionResults([]); }}><span className={`method-dot ${item.method.toLowerCase()}`}>{item.method === "GET" ? "G" : item.method[0]}</span><span className="tree-request-name">{item.name}</span></button>)}
          </div>)}
        </div>
        <button
          className={`side-nav-item ${activeNav === "Environments" ? "active" : ""}`}
          onClick={() => setActiveNav("Environments")}
        >
          <Globe2 size={16} />
          <span>Environments</span>
        </button>
        <button
          className={`side-nav-item ${activeNav === "Test suites" ? "active" : ""}`}
          onClick={() => { setActiveNav("Test suites"); setShowSuitePanel(true); }}
        >
          <ListChecks size={16} />
          <span>Test suites</span>
        </button>
        <button className={`side-nav-item ${activeNav === "Git" ? "active" : ""}`} onClick={() => { setActiveNav("Git"); setShowGitPanel(true); void runGit("status"); }}><GitBranch size={16} /><span>Git</span></button>
        <div className="sidebar-section-title history-heading">
          <span>HISTORY</span>
          <div className="history-actions"><button className="icon-button small" title="Clear history" onClick={() => setHistory([])}><Trash2 size={13} /></button><button className="icon-button small" onClick={() => setShowHistory((value) => !value)}><ChevronDown size={14} /></button></div>
        </div>
        {showHistory &&
          history.length > 0 &&
          history.slice(0, 4).map((item, index) => (
            <div className="history-item" key={`${item.time}-${index}`}>
              <span className="history-status">{item.status}</span>
              <button className="history-open" onClick={() => { setResponse({ status: item.status, statusText: "History", headers: {}, body: item.bodyPreview, durationMs: item.duration, sizeBytes: new Blob([item.bodyPreview]).size, truncated: true }); setAssertionResults(item.assertionResults); setResponseTab("Body"); setShowHistory(false); }}>{item.method} {item.name}</button>
              <span className="history-time">{item.time}</span>
            </div>
          ))}
        <div className="sidebar-bottom">
          <div className="upgrade-card">
            <div className="upgrade-icon">
              <Sparkles size={15} />
            </div>
            <strong>Make your workflow fly</strong>
            <p>Unlock AI-powered debugging and team workspaces.</p>
            <button onClick={() => setShowAssistant(true)}>
              Explore Pro <ArrowDownToLine size={13} />
            </button>
          </div>
          <div className="sidebar-footer">
            <span>
              <ShieldCheck size={13} /> Your data stays local
            </span>
            <CircleHelp size={15} />
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs">
            <span className="crumb-muted">{request.collectionName ?? "My API collection"}</span>
            <ChevronRight size={13} />
            <span>{request.name}</span>
          </div>
          <div className="topbar-right">
            <div className="sync-state">
              <span className="sync-dot" /> {cloudSession.connected ? "Cloud connected" : "Local workspace"}
            </div>
            <button
              className="invite-btn"
              title="Invite team members"
              onClick={() => {
                setTeamTab("members");
                setShowTeamModal(true);
                if (cloudSession.connected) void loadCloudWorkspaces();
              }}
            >
              <UserPlus size={13} /> Invite
            </button>
            <span className="topbar-divider" />
            <button className="icon-button" title="Help">
              <CircleHelp size={17} />
            </button>
            <button
              className="avatar small-avatar"
              title="Team and account menu"
              onClick={() => {
                setShowAccountMenu((v) => !v);
                if (cloudSession.connected) void loadCloudWorkspaces();
              }}
            >
              {cloudSession.email?.slice(0, 1).toUpperCase() ?? "VK"}
            </button>
          </div>
        </header>
        <div className="request-tabs">
          <div className="request-tab active">
            <span className="method-label">{request.method}</span>
            <input
              aria-label="Request name"
              value={request.name}
              onChange={(event) => updateRequest({ name: event.target.value })}
            />
            <button
              className="tab-close"
              onClick={() => {
                if (workspace.requests.length > 1) {
                  const next = workspace.requests.find(
                    (item) => item.id !== request.id,
                  )!;
                  setWorkspace((current) => ({
                    ...current,
                    requests: current.requests.filter(
                      (item) => item.id !== request.id,
                    ),
                    activeRequestId: next.id,
                  }));
                }
              }}
            >
              <X size={13} />
            </button>
          </div>
          <button className="new-tab" onClick={() => addRequest()}>
            <Plus size={16} />
          </button>
          <button className="tabs-menu">
            <ChevronDown size={14} />
          </button>
        </div>

        <section className="request-workspace">
          <div className="request-heading">
            <div>
              <div className="eyebrow">
                REQUEST BUILDER <span className="heading-dot">·</span> REST API
              </div>
              <h1>{request.name}</h1>
            </div>
            <div className="heading-actions">
              <input ref={openApiFileRef} type="file" accept=".json,.yaml,.yml,.bru,.har,application/json,text/yaml,application/yaml" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void importOpenApiFile(file); event.currentTarget.value = ""; }} />
              <button className="outline-button" title="Import OpenAPI 3, Swagger 2, Postman v2.1, Insomnia v4, HAR, or Bruno (.bru)" onClick={() => openApiFileRef.current?.click()}><FileUp size={14} /> Import</button>
              <button className="outline-button" title="Export OpenAPI 3" onClick={downloadOpenApi}><FileDown size={14} /> OpenAPI</button>
              <button className="outline-button" title="Export Postman v2.1" onClick={downloadPostman}><FileDown size={14} /> Postman</button>
              <button className="outline-button" title="Generate code snippets" onClick={() => setShowCodeSnippet(true)}><Code2 size={14} /> Code</button>
              <button className="outline-button" onClick={() => { setShowCurlImport(true); setCurlError(""); }}><ClipboardPaste size={14} /> cURL</button>
              <button className="outline-button" onClick={() => { setCloudError(""); setCloudNotice(""); setShowCloudPanel(true); if (cloudSession.connected) void loadCloudWorkspaces().catch((cause) => setCloudError(cause instanceof Error ? cause.message : "Could not load workspaces")); }}><Cloud size={15} /> Sync</button>
              <button
                className="outline-button"
                onClick={() => setShowHistory(true)}
              >
                <Clock3 size={15} /> History
              </button>
              <button className="outline-button" onClick={() => setShowAuthPanel(true)}>
                <LockKeyhole size={15} /> Auth <ChevronDown size={13} />
              </button>
            </div>
          </div>
          {(openApiNotice || openApiError) && <div className={`openapi-notice ${openApiError ? "error" : ""}`}><span>{openApiError || openApiNotice}</span><button onClick={() => { setOpenApiNotice(""); setOpenApiError(""); }}>×</button></div>}
          <div className="url-bar">
            <div className="method-select">
              <select
                value={request.method}
                onChange={(event) =>
                  updateRequest({ method: event.target.value as HttpMethod })
                }
                aria-label="HTTP method"
              >
                {methods.map((method) => (
                  <option key={method}>{method}</option>
                ))}
              </select>
              <ChevronDown size={13} />
            </div>
            <div className="url-input-wrap">
              <input
                value={request.url}
                onChange={(event) => updateRequest({ url: event.target.value })}
                onPaste={(event) => {
                  const text = event.clipboardData.getData("text");
                  if (/^\s*curl(?:\.exe)?\s/i.test(text)) {
                    event.preventDefault(); setCurlInput(text); setParsedCurl(null); setCurlError(""); setShowCurlImport(true);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void sendRequest();
                }}
                placeholder="Enter request URL or use {{baseUrl}}"
                aria-label="Request URL"
              />
              <button
                title="Use environment variable"
                className="variable-hint"
                onClick={() => setShowEnvironment(true)}
              >
                <Braces size={16} />
              </button>
            </div>
            <button
              className="send-button"
              onClick={() => void sendRequest()}
              disabled={isSending}
            >
              {isSending ? (
                <span className="spinner" />
              ) : (
                <Zap size={15} fill="currentColor" />
              )}
              {isSending ? "Sending" : "Send request"}
              <span className="send-shortcut">⌘ ↵</span>
            </button>
            <button className="save-button" title="Saved locally">
              <Check size={15} />
            </button>
          </div>

          <div className="request-meta">
            <div className="request-subtabs">
              {["Params", "Headers", "Body", "Scripts", "Tests", "Settings"].map((tab) => (
                <button
                  key={tab}
                  className={activeTab === tab ? "active" : ""}
                  onClick={() => setActiveTab(tab)}
                >
                  {tab}
                  {tab === "Headers" && request.headers.length > 0 && (
                    <span className="mini-count">{request.headers.length}</span>
                  )}
                  {tab === "Tests" && (
                    <span className="mini-count purple-count">
                      {assertions.length}
                    </span>
                  )}
                </button>
              ))}
            </div>
            <button
              className="environment-selector"
              onClick={() => setShowEnvironment((value) => !value)}
            >
              <span className="env-dot" />
              {environment.name}
              <ChevronDown size={13} />
            </button>
          </div>

          <div className="request-config">
            {activeTab === "Params" && (
              <div className="key-value-table">
                <div className="kv-heading">
                  <span>QUERY PARAMETERS</span>
                  <button
                    onClick={() =>
                      setQueryParams((current) => [...current, pair()])
                    }
                  >
                    <Plus size={14} /> Add parameter
                  </button>
                </div>
                {queryParams.map((item) => (
                  <div className="kv-row" key={item.id}>
                    <input
                      type="checkbox"
                      checked={item.enabled}
                      onChange={(event) =>
                        updatePair(
                          queryParams,
                          item.id,
                          { enabled: event.target.checked },
                          setQueryParams,
                        )
                      }
                    />
                    <input
                      placeholder="Key"
                      value={item.key}
                      onChange={(event) =>
                        updatePair(
                          queryParams,
                          item.id,
                          { key: event.target.value },
                          setQueryParams,
                        )
                      }
                    />
                    <input
                      placeholder="Value"
                      value={item.value}
                      onChange={(event) =>
                        updatePair(
                          queryParams,
                          item.id,
                          { value: event.target.value },
                          setQueryParams,
                        )
                      }
                    />
                    <button
                      className="row-remove"
                      onClick={() =>
                        setQueryParams((current) =>
                          current.filter((row) => row.id !== item.id),
                        )
                      }
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
                <div className="table-placeholder">
                  Add a query parameter to your request URL
                </div>
              </div>
            )}
            {activeTab === "Headers" && (
              <div className="key-value-table">
                <div className="kv-heading">
                  <span>REQUEST HEADERS</span>
                  <button
                    onClick={() =>
                      updateRequest({ headers: [...request.headers, pair()] })
                    }
                  >
                    <Plus size={14} /> Add header
                  </button>
                </div>
                {request.headers.map((item) => (
                  <div className="kv-row" key={item.id}>
                    <input
                      type="checkbox"
                      checked={item.enabled}
                      onChange={(event) =>
                        updatePair(
                          request.headers,
                          item.id,
                          { enabled: event.target.checked },
                          (headers) => updateRequest({ headers }),
                        )
                      }
                    />
                    <input
                      placeholder="Header"
                      value={item.key}
                      onChange={(event) =>
                        updatePair(
                          request.headers,
                          item.id,
                          { key: event.target.value },
                          (headers) => updateRequest({ headers }),
                        )
                      }
                    />
                    <input
                      placeholder="Value"
                      value={item.value}
                      onChange={(event) =>
                        updatePair(
                          request.headers,
                          item.id,
                          { value: event.target.value },
                          (headers) => updateRequest({ headers }),
                        )
                      }
                    />
                    <button
                      className="row-remove"
                      onClick={() =>
                        updateRequest({
                          headers: request.headers.filter(
                            (row) => row.id !== item.id,
                          ),
                        })
                      }
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
                {request.headers.length === 0 && (
                  <div className="table-placeholder">No headers added</div>
                )}
              </div>
            )}
            {activeTab === "Body" && (
              <div className="body-editor">
                <div className="body-toolbar">
                  <div className="body-types">
                    {(["none", "json", "text", "urlencoded", "form", "graphql"] as const).map((type) => (
                      <button
                        key={type}
                        className={request.bodyType === type ? "active" : ""}
                        onClick={() => updateRequest({ bodyType: type })}
                      >
                        {{ none: "none", json: "JSON", text: "Text", urlencoded: "URL encoded", form: "Form data", graphql: "GraphQL" }[type]}
                      </button>
                    ))}
                  </div>
                  <span>
                    <Braces size={13} /> {request.bodyType === "graphql" ? "GraphQL query + variables" : request.bodyType === "form" ? "Multipart form" : request.bodyType === "urlencoded" ? "application/x-www-form-urlencoded" : request.bodyType === "json" ? "JSON" : "Text"}
                  </span>
                </div>
                {request.bodyType === "graphql" ? (
                  <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 8, flex: 1 }}>
                    <textarea
                      value={request.graphql?.query ?? ""}
                      onChange={(e) => updateRequest({ graphql: { query: e.target.value, variables: request.graphql?.variables ?? "{}", operationName: request.graphql?.operationName } })}
                      placeholder={"query GetUsers {\n  users { id name }\n}"}
                      spellCheck={false}
                    />
                    <textarea
                      value={request.graphql?.variables ?? "{}"}
                      onChange={(e) => updateRequest({ graphql: { query: request.graphql?.query ?? "", variables: e.target.value, operationName: request.graphql?.operationName } })}
                      placeholder={'{\n  "limit": 10\n}'}
                      spellCheck={false}
                    />
                  </div>
                ) : request.bodyType === "form" ? <div className="form-fields"><div className="kv-heading"><span>FORM FIELDS (TEXT &amp; FILE)</span><button onClick={() => updateRequest({ formData: [...(request.formData ?? []), pair()] })}><Plus size={14} /> Add field</button></div>{(request.formData ?? []).map((field) => <div className="kv-row" key={field.id}><input type="checkbox" checked={field.enabled} onChange={(event) => updatePair(request.formData ?? [], field.id, { enabled: event.target.checked }, (formData) => updateRequest({ formData }))} /><input placeholder="Field name" value={field.key} onChange={(event) => updatePair(request.formData ?? [], field.id, { key: event.target.value }, (formData) => updateRequest({ formData }))} />{field.type === "file" ? <button className="outline-button" onClick={() => { void window.apiPilot?.pickFile().then((fp) => { if (fp) updatePair(request.formData ?? [], field.id, { filePath: fp, value: fp }, (formData) => updateRequest({ formData })); }); }}>{field.filePath ? field.filePath.split(/[\\/]/).pop() : "Choose file"}</button> : <input placeholder="Value" value={field.value} onChange={(event) => updatePair(request.formData ?? [], field.id, { value: event.target.value }, (formData) => updateRequest({ formData }))} />}<button className="row-remove" title="Toggle file/text" onClick={() => updatePair(request.formData ?? [], field.id, { type: field.type === "file" ? "text" : "file" }, (formData) => updateRequest({ formData }))}>{field.type === "file" ? "F" : "T"}</button><button className="row-remove" onClick={() => updateRequest({ formData: (request.formData ?? []).filter((item) => item.id !== field.id) })}><X size={14} /></button></div>)}{!request.formData?.length && <div className="table-placeholder">Add text or file fields for multipart/form-data uploads.</div>}</div> : <textarea
                  value={request.body}
                  onChange={(event) =>
                    updateRequest({ body: event.target.value })
                  }
                  placeholder={request.bodyType === "urlencoded" ? "key=value&another=value" : '{\n  "key": "value"\n}'}
                  spellCheck={false}
                  disabled={request.bodyType === "none"}
                />}
              </div>
            )}
            {activeTab === "Scripts" && (
              <div className="script-editor-panel">
                <div className="kv-heading"><span>PRE-REQUEST SCRIPT (pm.* sandboxed)</span></div>
                <textarea
                  value={request.preRequestScript ?? ""}
                  onChange={(e) => updateRequest({ preRequestScript: e.target.value })}
                  placeholder={'// Example:\npm.environment.set("ts", Date.now());\npm.request.headers.upsert({ key: "X-Req-Time", value: String(Date.now()) });'}
                  spellCheck={false}
                />
                <div className="kv-heading"><span>POST-RESPONSE SCRIPT (pm.test / pm.expect)</span></div>
                <textarea
                  value={request.postResponseScript ?? ""}
                  onChange={(e) => updateRequest({ postResponseScript: e.target.value })}
                  placeholder={'// Example:\npm.test("Status is 200", () => pm.response.to.have.status(200));\nconst data = pm.response.json();\nif (data.token) pm.environment.set("token", data.token);'}
                  spellCheck={false}
                />
              </div>
            )}
            {activeTab === "Settings" && (
              <div className="settings-grid">
                <label>Timeout (ms)
                  <input className="compact-input" type="number" min={1000} max={120000} value={request.settings?.timeoutMs ?? 15000} onChange={(e) => updateRequest({ settings: { ...request.settings, timeoutMs: Number(e.target.value) } })} />
                </label>
                <label>Proxy URL (optional)
                  <input className="compact-input" placeholder="http://127.0.0.1:8888" value={request.settings?.proxyUrl ?? ""} onChange={(e) => updateRequest({ settings: { ...request.settings, proxyUrl: e.target.value } })} />
                </label>
                <label className="approval-check">
                  <input type="checkbox" checked={Boolean(request.settings?.followRedirects)} onChange={(e) => updateRequest({ settings: { ...request.settings, followRedirects: e.target.checked } })} />
                  Follow redirects automatically (max {request.settings?.maxRedirects ?? 10})
                </label>
                <label className="approval-check">
                  <input type="checkbox" checked={request.settings?.verifySsl !== false} onChange={(e) => updateRequest({ settings: { ...request.settings, verifySsl: e.target.checked } })} />
                  Verify SSL/TLS certificates
                </label>
                <label className="approval-check">
                  <input type="checkbox" checked={request.settings?.sendCookies !== false} onChange={(e) => updateRequest({ settings: { ...request.settings, sendCookies: e.target.checked } })} />
                  Send cookies from Cookie Jar
                </label>
                <label style={{ gridColumn: "1 / -1" }}>Description / Documentation notes
                  <input className="compact-input" placeholder="Describe what this endpoint does…" value={request.description ?? ""} onChange={(e) => updateRequest({ description: e.target.value })} />
                </label>
              </div>
            )}
            {activeTab === "Tests" && (
              <div className="assertions-panel">
                <div className="kv-heading">
                  <div>
                    <span>DETERMINISTIC ASSERTIONS</span>
                    <p>Assertions run locally against each response.</p>
                  </div>
                  <button onClick={addAssertion}>
                    <Plus size={14} /> Add assertion
                  </button>
                </div>
                {assertions.map((item) => (
                  <div className="assertion-row" key={item.id}>
                    <input
                      type="checkbox"
                      checked={item.enabled}
                      onChange={(event) =>
                        updateAssertion(item.id, {
                          enabled: event.target.checked,
                        })
                      }
                    />
                    <input
                      className="assertion-name"
                      value={item.name}
                      onChange={(event) =>
                        updateAssertion(item.id, { name: event.target.value })
                      }
                    />
                    <select
                      value={item.type}
                      onChange={(event) =>
                        updateAssertion(item.id, {
                          type: event.target.value as Assertion["type"],
                        })
                      }
                    >
                      <option value="status">Status</option>
                      <option value="json_path">JSON path</option>
                    </select>
                    {item.type === "json_path" && (
                      <input
                        placeholder="$.data.id"
                        value={item.path ?? ""}
                        onChange={(event) =>
                          updateAssertion(item.id, { path: event.target.value })
                        }
                      />
                    )}
                    <select
                      value={item.operator}
                      onChange={(event) =>
                        updateAssertion(item.id, {
                          operator: event.target.value as Assertion["operator"],
                        })
                      }
                    >
                      <option value="exists">exists</option>
                      <option value="equals">equals</option>
                      <option value="not_equals">does not equal</option>
                      <option value="contains">contains</option>
                      <option value="greater_than">greater than</option>
                      <option value="less_than">less than</option>
                    </select>
                    {item.operator !== "exists" && (
                      <input
                        value={item.expected === undefined ? "" : typeof item.expected === "string" ? item.expected : JSON.stringify(item.expected)}
                        onChange={(event) =>
                          updateAssertion(item.id, { expected: item.type === "status" ? Number(event.target.value) : (() => { try { return JSON.parse(event.target.value); } catch { return event.target.value; } })() })
                        }
                      />
                    )}
                    {assertionResults.find(
                      (result) => result.id === item.id,
                    ) && (
                      <span
                        className={`assertion-indicator ${assertionResults.find((result) => result.id === item.id)?.passed ? "pass" : "fail"}`}
                      >
                        {assertionResults.find(
                          (result) => result.id === item.id,
                        )?.passed ? (
                          <Check size={12} />
                        ) : (
                          <X size={12} />
                        )}
                      </span>
                    )}
                    <button
                      className="row-remove"
                      onClick={() =>
                        setWorkspace((current) => ({
                          ...current,
                          assertionsByRequest: { ...current.assertionsByRequest, [request.id]: assertions.filter((row) => row.id !== item.id) },
                        }))
                      }
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="response-workspace">
          <div className="response-header">
            <div className="response-title">
              <span className="response-indicator" />
              <h2>Response</h2>
              {response && (
                <span
                  className={`status-pill ${response.status >= 200 && response.status < 300 ? "success" : "error"}`}
                >
                  {response.status} {response.statusText}
                </span>
              )}
            </div>
            <div className="response-stats">
              {response ? (
                <>
                  <span>
                    <Clock3 size={13} /> {response.durationMs} ms
                  </span>
                  <span>
                    <ArrowDownToLine size={13} />{" "}
                    {response.sizeBytes > 1024
                      ? `${(response.sizeBytes / 1024).toFixed(1)} KB`
                      : `${response.sizeBytes} B`}
                  </span>
                </>
              ) : (
                <span className="response-empty-label">
                  Send a request to see the response
                </span>
              )}
            </div>
          </div>
          {response && (
            <div className="result-strip">
              <div
                className={`result-icon ${passed === enabledAssertions.length ? "good" : "bad"}`}
              >
                {passed === enabledAssertions.length ? (
                  <Check size={13} />
                ) : (
                  <AlertCircle size={13} />
                )}
              </div>
              <strong>
                {passed} / {enabledAssertions.length} tests passed
              </strong>
              <span className="result-divider" />
              {assertionResults.map((item) => (
                <span
                  key={item.id}
                  className={`result-chip ${item.passed ? "pass" : "fail"}`}
                >
                  <span />
                  {item.name}
                </span>
              ))}
              <button
                className="assistant-inline"
                onClick={() => setShowAssistant(true)}
              >
                <Sparkles size={13} /> Explain response
              </button>
            </div>
          )}
          {error && (
            <div className="error-banner">
              <AlertCircle size={15} />
              <span>{error}</span>
              <button onClick={() => setError("")}>
                <X size={14} />
              </button>
            </div>
          )}
          <div className="response-tabs-row">
            <div className="response-tabs">
              {["Body", "Headers", "Cookies", "Tests", "Console"].map((tab) => (
                <button
                  key={tab}
                  className={responseTab === tab ? "active" : ""}
                  onClick={() => setResponseTab(tab)}
                >
                  {tab}
                  {tab === "Tests" && response && (
                    <span className="mini-count">
                      {assertionResults.length}
                    </span>
                  )}
                  {tab === "Console" && consoleLogs.length > 0 && (
                    <span className="mini-count">{consoleLogs.length}</span>
                  )}
                </button>
              ))}
            </div>
            {response && (
              <div className="response-tools">
                <button className="format-button" title="Save response as example & mock route" onClick={saveResponseAsExample}>
                  Save example
                </button>
                <button className="format-button" title="Compare with history" onClick={() => setShowDiff(true)}>
                  <GitCompare size={12} /> Diff
                </button>
                {response.bodyEncoding !== "base64" && <button
                  className="icon-button"
                  onClick={() => void copyBody()}
                  title="Copy response"
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                </button>}
                <button className="icon-button" title="Download response" onClick={downloadResponse}>
                  <ArrowDownToLine size={14} />
                </button>
              </div>
            )}
          </div>
          {response?.timing && (
            <div className="timing-bar">
              <span>TTFB: <strong>{response.timing.ttfbMs} ms</strong></span>
              <span>Download: <strong>{response.timing.downloadMs} ms</strong></span>
              <span>Total: <strong>{response.timing.totalMs} ms</strong></span>
              {(response.redirectChain?.length ?? 0) > 0 && <span>Redirects: <strong>{response.redirectChain!.length}</strong></span>}
            </div>
          )}
          <div className="response-content">
            {responseTab === "Body" &&
              (response ? response.bodyEncoding === "base64" ? (
                <div className="binary-response"><div className="binary-icon"><FileDown size={22} /></div><strong>Binary response</strong><p>{response.contentType ?? "Unknown content type"} · {response.sizeBytes.toLocaleString()} bytes{response.truncated ? " · preview truncated" : ""}</p><button className="cloud-primary" onClick={downloadResponse}><FileDown size={14} /> Download response</button></div>
              ) : (
                <pre className="code-view">
                  <span className="line-numbers">
                    {displayedBody
                      .split("\n")
                      .map((_, index) => `${index + 1}\n`)
                      .join("")}
                  </span>
                  <code>{displayedBody || "(empty response body)"}</code>
                </pre>
              ) : (
                <div className="response-empty">
                  <div className="empty-graphic">
                    <div className="empty-ring ring-one" />
                    <div className="empty-ring ring-two" />
                    <div className="empty-core">
                      <TerminalSquare size={24} />
                    </div>
                    <span className="orbit orbit-one">
                      <Radio size={13} />
                    </span>
                    <span className="orbit orbit-two">
                      <Code2 size={13} />
                    </span>
                  </div>
                  <strong>Ready when you are</strong>
                  <p>
                    Send a request to inspect the response, validate assertions,
                    and debug your API.
                  </p>
                  <button onClick={() => void sendRequest()}>
                    <Zap size={13} /> Send request <span>⌘ ↵</span>
                  </button>
                  <div className="empty-shortcuts">
                    <span>
                      <kbd>⌘</kbd> <kbd>↵</kbd> to send
                    </span>
                    <span>
                      <kbd>⌘</kbd> <kbd>S</kbd> to save
                    </span>
                  </div>
                </div>
              ))}
            {responseTab === "Headers" && (
              <div className="response-header-list">
                {response ? (
                  Object.entries(response.headers).map(([key, value]) => (
                    <div key={key}>
                      <span>{key}</span>
                      <code>{value}</code>
                    </div>
                  ))
                ) : (
                  <div className="muted-empty">
                    Response headers will appear here.
                  </div>
                )}
              </div>
            )}
            {responseTab === "Tests" && (
              <div className="response-tests">
                {response ? (
                  assertionResults.map((item) => (
                    <div className="test-result-row" key={item.id}>
                      <span
                        className={`test-result-icon ${item.passed ? "pass" : "fail"}`}
                      >
                        {item.passed ? <Check size={13} /> : <X size={13} />}
                      </span>
                      <div>
                        <strong>{item.name}</strong>
                        <p>{item.message}</p>
                      </div>
                      <span className="test-actual">
                        {item.actual === undefined
                          ? "undefined"
                          : JSON.stringify(item.actual)}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="muted-empty">
                    Run a request to evaluate your assertions.
                  </div>
                )}
              </div>
            )}
            {responseTab === "Cookies" && (
              <div className="response-header-list">
                {response?.cookies?.length ? (
                  response.cookies.map((c, idx) => (
                    <div key={`${c.domain}-${c.name}-${idx}`}>
                      <span>{c.name} <small style={{ color: "#737884" }}>({c.domain})</small></span>
                      <code>{c.value}</code>
                    </div>
                  ))
                ) : (
                  <div className="muted-empty">No Set-Cookie headers returned by this response.</div>
                )}
              </div>
            )}
            {responseTab === "Console" && (
              consoleLogs.length > 0 ? (
                <div className="console-log-list">
                  {consoleLogs.map((log) => (
                    <div key={log.id} className={`console-log-row lvl-${log.level}`}>
                      <span>[{log.source}]</span>
                      <span>{log.message}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="muted-empty console-empty">
                  <TerminalSquare size={19} />
                  Request logs and script console output will appear here.
                </div>
              )
            )}
          </div>
          <footer className="statusbar">
            <div>
              <span className="statusbar-dot" /> Ready
            </div>
            <div>
              <span>HTTP/1.1</span>
              <span>UTF-8</span>
              <span>JSON</span>
              <button onClick={() => setShowAssistant(true)}>
                <Sparkles size={12} /> AI assistant{" "}
                <span className="soon">PREVIEW</span>
              </button>
            </div>
          </footer>
        </section>
      </main>

      {showEnvironment && (
        <div
          className="popover-backdrop"
          onClick={() => setShowEnvironment(false)}
        >
          <div
            className="environment-popover"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="popover-title">
              <div>
                <Globe2 size={16} />
                <strong>Environments</strong>
              </div>
              <button
                className="icon-button"
                onClick={() => setShowEnvironment(false)}
              >
                <X size={14} />
              </button>
            </div>
            <p>Variables are resolved locally when you send a request.</p>
            {workspace.environments.map((env) => (
              <button
                key={env.id}
                className={`env-option ${env.id === environment.id ? "selected" : ""}`}
                onClick={() => {
                  setWorkspace((current) => ({
                    ...current,
                    activeEnvironmentId: env.id,
                  }));
                  setShowEnvironment(false);
                }}
                onDoubleClick={(event) => { event.preventDefault(); const name = window.prompt("Rename environment", env.name); if (name?.trim()) setWorkspace((current) => ({ ...current, environments: current.environments.map((item) => item.id === env.id ? { ...item, name: name.trim() } : item) })); }}
              >
                <span className="env-dot" />
                <span>{env.name}</span>
                {env.id === environment.id && <Check size={14} />}
              </button>
            ))}
            <button className="add-env-button" onClick={addEnvironment}>
              <Plus size={14} /> New environment
            </button>
            {environment.id !== "env-default" && (
              <div className="env-variables">
                {Object.entries(environment.values).map(([key, value]) => (
                  <div key={key} className="env-variable-row"><code>{`{{${key}}}`}</code><input aria-label={`Value for ${key}`} value={environment.secretKeys?.includes(key) ? environmentSecretDrafts[`${environment.id}:${key}`] ?? "" : value} placeholder={environment.secretKeys?.includes(key) ? "Stored securely · enter to replace" : "Value"} type={environment.secretKeys?.includes(key) ? "password" : "text"} onChange={(event) => environment.secretKeys?.includes(key) ? setEnvironmentSecretDrafts((current) => ({ ...current, [`${environment.id}:${key}`]: event.target.value })) : setWorkspace((current) => ({ ...current, environments: current.environments.map((item) => item.id === environment.id ? { ...item, values: { ...item.values, [key]: event.target.value } } : item) }))} />{environment.secretKeys?.includes(key) && <button title="Save encrypted value" disabled={!environmentSecretDrafts[`${environment.id}:${key}`]} onClick={() => { const secret = environmentSecretDrafts[`${environment.id}:${key}`]; if (!secret) return; window.apiPilot?.setEnvironmentSecret(environment.id, key, secret).then(() => setEnvironmentSecretDrafts((current) => { const next = { ...current }; delete next[`${environment.id}:${key}`]; return next; })).catch((reason) => setError(String(reason))); }}><Check size={12} /></button>}<button title={`Remove ${key}`} onClick={() => { if (environment.secretKeys?.includes(key)) void window.apiPilot?.removeEnvironmentSecret(environment.id, key).catch((reason) => setError(String(reason))); setWorkspace((current) => ({ ...current, environments: current.environments.map((item) => { if (item.id !== environment.id) return item; const values = { ...item.values }; delete values[key]; return { ...item, values, secretKeys: item.secretKeys?.filter((name) => name !== key) }; }) })); }}><X size={12} /></button></div>
                ))}
                <button
                  onClick={() => {
                    const key = window.prompt("Variable name");
                    if (!key?.trim()) return;
                    const trimmedKey = key.trim();
                    if (environment.values[trimmedKey] !== undefined) {
                      window.alert("That variable already exists.");
                      return;
                    }
                    const secret = window.confirm("Store this variable as an encrypted secret? Choose Cancel for a regular workspace variable.");
                    if (secret) {
                      const value = window.prompt(`Secret value for ${trimmedKey}`, "");
                      if (value === null) return;
                      if (!window.apiPilot?.setEnvironmentSecret) {
                        window.alert("Encrypted secrets are available in the desktop app.");
                        return;
                      }
                      void window.apiPilot.setEnvironmentSecret(environment.id, trimmedKey, value).then(() => setWorkspace((current) => ({
                        ...current,
                        environments: current.environments.map((item) => item.id === environment.id ? { ...item, values: { ...item.values, [trimmedKey]: "" }, secretKeys: [...new Set([...(item.secretKeys ?? []), trimmedKey])] } : item),
                      }))).catch((reason) => setError(String(reason)));
                      return;
                    }
                    const value = window.prompt(`Value for ${key}`, "") ?? "";
                    setWorkspace((current) => ({
                      ...current,
                      environments: current.environments.map((item) =>
                        item.id === environment.id
                          ? {
                              ...item,
                              values: { ...item.values, [trimmedKey]: value },
                            }
                          : item,
                      ),
                    }));
                  }}
                >
                  + Add variable
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {showCurlImport && (
        <div className="assistant-backdrop" onClick={() => setShowCurlImport(false)}>
          <div className="curl-import-panel" onClick={(event) => event.stopPropagation()}>
            <header className="cloud-panel-header"><div><ClipboardPaste size={17} /><span><strong>Import cURL</strong><small>Paste a command. It is parsed locally and never executed.</small></span></div><button className="icon-button" onClick={() => setShowCurlImport(false)}><X size={16} /></button></header>
            <div className="curl-import-content"><label htmlFor="curl-command">cURL command</label><textarea id="curl-command" value={curlInput} onChange={(event) => setCurlInput(event.target.value)} placeholder={'curl --request POST \\\n  --url https://api.example.com/items \\\n  --header \'Content-Type: application/json\' \\\n  --data \'{"name":"sample"}\''} spellCheck={false} autoFocus />
              {curlError && <div className="cloud-error"><AlertCircle size={14} />{curlError}</div>}
              {parsedCurl && <><div className="curl-preview-title"><Check size={14} /> Parsed request preview</div><div className="curl-preview"><span><b>Method</b>{parsedCurl.method}</span><span><b>URL</b><code>{parsedCurl.url}{parsedCurl.queryParams.length ? `?${parsedCurl.queryParams.map((item) => `${item.key}=${item.value}`).join("&")}` : ""}</code></span><span><b>Headers</b>{parsedCurl.headers.length ? parsedCurl.headers.map((item) => `${item.key}: ${/authorization|cookie/i.test(item.key) ? "[credential]" : item.value}`).join("\n") : "None"}</span><span><b>Body</b>{parsedCurl.bodyType === "none" ? "None" : `${parsedCurl.bodyType} · ${parsedCurl.body.length} characters`}</span></div>{parsedCurl.warnings.length > 0 && <div className="curl-warnings">{parsedCurl.warnings.map((warning, index) => <p key={index}><AlertCircle size={12} />{warning}</p>)}</div>}</>}
              <div className="curl-import-actions"><button className="outline-button" onClick={() => { setShowCurlImport(false); setCurlInput(""); setParsedCurl(null); }}>Cancel</button><button className="cloud-primary" disabled={!parsedCurl} onClick={() => void applyCurlImport()}>Import request</button></div>
            </div>
          </div>
        </div>
      )}
      <SuiteRunnerModal
        open={showSuitePanel}
        onClose={() => setShowSuitePanel(false)}
        collectionName={activeCollectionName}
        requests={workspace.requests.filter((item) => (item.collectionName ?? "My API collection") === activeCollectionName)}
        assertionsByRequest={workspace.assertionsByRequest ?? {}}
        fallbackAssertions={workspace.assertions}
        environmentId={environment.id}
        environmentValues={Object.fromEntries(Object.entries(environment.values).filter(([key]) => !environment.secretKeys?.includes(key)))}
      />
      <CommandPalette
        open={showPalette}
        onClose={() => setShowPalette(false)}
        requests={workspace.requests}
        actions={paletteActions}
        onSelectRequest={(id) => {
          setWorkspace((c) => ({ ...c, activeRequestId: id }));
          setResponse(null);
          setAssertionResults([]);
        }}
      />
      <CodeSnippetModal open={showCodeSnippet} onClose={() => setShowCodeSnippet(false)} request={request} />
      <CookieManagerModal open={showCookies} onClose={() => setShowCookies(false)} />
      <MockServerModal
        open={showMockServer}
        onClose={() => setShowMockServer(false)}
        routes={workspace.mockRoutes ?? []}
        onChangeRoutes={(mockRoutes) => setWorkspace((c) => ({ ...c, mockRoutes }))}
      />
      <DiffViewerModal
        open={showDiff}
        onClose={() => setShowDiff(false)}
        currentBody={response?.body ?? ""}
        historyOptions={history.map((h) => ({ id: h.id, label: `${h.method} ${h.name} (${h.status} · ${h.time})`, body: h.bodyPreview }))}
        aiConfigured={aiProvider.configured}
      />
      <DocsModal
        open={showDocs}
        onClose={() => setShowDocs(false)}
        collectionName={activeCollectionName}
        requests={workspace.requests.filter((item) => (item.collectionName ?? "My API collection") === activeCollectionName)}
      />
      {showAccountMenu && (
        <div className="popover-backdrop" onClick={() => setShowAccountMenu(false)}>
          <div className="account-menu-popover" onClick={(e) => e.stopPropagation()}>
            <div className="account-menu-header">
              <strong>{cloudSession.connected ? (cloudWorkspaces.find((w) => w.id === cloudWorkspaceId)?.name ?? "Team workspace") : "Personal workspace"}</strong>
              <small>{cloudSession.connected ? cloudSession.email : "Local · Free plan"}</small>
            </div>
            <button className="account-menu-item" onClick={() => { setShowAccountMenu(false); setTeamTab("teams"); setShowTeamModal(true); }}>
              <Users size={14} /> Switch team / Add team
            </button>
            <button className="account-menu-item" onClick={() => { setShowAccountMenu(false); setTeamTab("members"); setShowTeamModal(true); }}>
              <UserPlus size={14} /> Members &amp; invitations
            </button>
            <button className="account-menu-item" onClick={() => { setShowAccountMenu(false); setTeamTab("audit"); setShowTeamModal(true); }}>
              <History size={14} /> Audit logs
            </button>
            <button className="account-menu-item" onClick={() => { setShowAccountMenu(false); setTeamTab("usage"); setShowTeamModal(true); }}>
              <Activity size={14} /> Usage &amp; plan
            </button>
            <div className="account-menu-sep" />
            <button className="account-menu-item" onClick={() => { setShowAccountMenu(false); setShowCloudPanel(true); }}>
              <Cloud size={14} /> {cloudSession.connected ? "Cloud sync settings" : "Sign in / Add account"}
            </button>
            {cloudSession.connected && (
              <button className="account-menu-item" onClick={() => { setShowAccountMenu(false); void cloudSignOut(); }}>
                <LogOut size={14} /> Sign out
              </button>
            )}
          </div>
        </div>
      )}
      <TeamManagementModal
        open={showTeamModal}
        initialTab={teamTab}
        onClose={() => setShowTeamModal(false)}
        session={cloudSession}
        workspaces={cloudWorkspaces}
        activeWorkspaceId={cloudWorkspaceId}
        onSelectWorkspace={setCloudWorkspaceId}
        onCreateWorkspace={async (name) => {
          if (!window.apiPilot) return;
          const item = await window.apiPilot.cloud.cloudCreateWorkspace(name);
          await loadCloudWorkspaces();
          setCloudWorkspaceId(item.id);
        }}
        onOpenCloudSignIn={() => setShowCloudPanel(true)}
        onSignOut={() => void cloudSignOut()}
        stats={{
          requests: workspace.requests.length,
          collections: (workspace.collections ?? ["My API collection"]).length,
          environments: workspace.environments.length,
        }}
      />
      <ProtocolModal open={showProtocols} onClose={() => setShowProtocols(false)} initialMode={protocolMode} />
      {showAuthPanel && (
        <div className="assistant-backdrop" onClick={() => setShowAuthPanel(false)}>
          <div className="auth-panel" onClick={(event) => event.stopPropagation()}>
            <header className="cloud-panel-header"><div><LockKeyhole size={17} /><span><strong>Request authentication</strong><small>{request.name} · encrypted local vault</small></span></div><button className="icon-button" onClick={() => setShowAuthPanel(false)}><X size={16} /></button></header>
            <div className="cloud-panel-content">
              <div className="privacy-note"><ShieldCheck size={14} /><span>Credentials are encrypted with your operating system credential facility and stay out of the saved request JSON.</span></div>
              <label>Authentication type<select value={authFormType} onChange={(event) => setAuthFormType(event.target.value as Exclude<RequestAuthType, "none">)}><option value="bearer">Bearer token</option><option value="basic">Basic authentication</option><option value="api_key">API key</option><option value="oauth2">OAuth 2.0 access token</option></select></label>
              {authFormType === "bearer" && <label>Token<input type="password" value={authToken} onChange={(event) => setAuthToken(event.target.value)} autoComplete="off" placeholder={requestAuthStatus.configured ? "Enter a replacement token" : "Paste bearer token"} /></label>}
              {authFormType === "oauth2" && <><label>Access token<input type="password" value={oauthAccessToken} onChange={(event) => setOauthAccessToken(event.target.value)} autoComplete="off" placeholder="Paste OAuth 2.0 access token" /></label><small className="git-hint">Paste a token issued by your OAuth provider. Browser based authorization flows are not configured here yet.</small></>}
              {authFormType === "api_key" && <><label>Key name<input value={authApiKeyName} onChange={(event) => setAuthApiKeyName(event.target.value)} placeholder="x-api-key" /></label><label>Key value<input type="password" value={authApiKeyValue} onChange={(event) => setAuthApiKeyValue(event.target.value)} autoComplete="off" /></label><label>Add key to<select value={authApiKeyLocation} onChange={(event) => setAuthApiKeyLocation(event.target.value as "header" | "query")}><option value="header">Header</option><option value="query">Query parameter</option></select></label></>}
              {authFormType === "basic" && <><label>Username<input value={authUsername} onChange={(event) => setAuthUsername(event.target.value)} autoComplete="off" /></label><label>Password<input type="password" value={authPassword} onChange={(event) => setAuthPassword(event.target.value)} autoComplete="new-password" /></label></>}
              {requestAuthStatus.configured && <div className="vault-status"><Check size={13} /> A {requestAuthStatus.type} credential is stored for this request.</div>}
              <div className="curl-import-actions"><button className="outline-button" onClick={() => setShowAuthPanel(false)}>Cancel</button>{requestAuthStatus.configured && <button className="outline-button" onClick={() => void clearRequestAuth()}>Remove saved credential</button>}<button className="cloud-primary" disabled={authFormType === "bearer" ? !authToken : authFormType === "basic" ? !authUsername || !authPassword : authFormType === "api_key" ? !authApiKeyName.trim() || !authApiKeyValue : !oauthAccessToken} onClick={() => void saveRequestAuth()}>Save encrypted credential</button></div>
            </div>
          </div>
        </div>
      )}
      {showCloudPanel && (
        <div className="assistant-backdrop" onClick={() => setShowCloudPanel(false)}>
          <div className="cloud-panel" onClick={(event) => event.stopPropagation()}>
            <header className="cloud-panel-header"><div><Cloud size={17} /><span><strong>Cloud workspace</strong><small>{cloudSession.connected ? cloudSession.serverUrl : "Connect to sync this request"}</small></span></div><button className="icon-button" onClick={() => setShowCloudPanel(false)}><X size={16} /></button></header>
            {!cloudSession.connected ? (
              <div className="cloud-panel-content">
                <div className="privacy-note"><LockKeyhole size={14} /><span>Session tokens are encrypted on this device. Request data is sent only when you press Sync request.</span></div>
                <label>API server origin<input value={cloudServerUrl} onChange={(event) => setCloudServerUrl(event.target.value)} placeholder="https://api.example.com" /></label>
                <label>Email<input type="email" value={cloudEmail} onChange={(event) => setCloudEmail(event.target.value)} autoComplete="username" /></label>
                <label>Password<input type="password" value={cloudPassword} onChange={(event) => setCloudPassword(event.target.value)} autoComplete={cloudRegister ? "new-password" : "current-password"} /></label>
                {cloudRegister && <label>First workspace name<input value={cloudWorkspaceName} onChange={(event) => setCloudWorkspaceName(event.target.value)} /></label>}
                <button className="cloud-primary" disabled={cloudBusy || !cloudEmail || !cloudPassword || (cloudRegister && !cloudWorkspaceName.trim())} onClick={() => void cloudConnect()}>{cloudBusy ? "Connecting…" : cloudRegister ? "Create account" : "Sign in"}</button>
                <button className="text-action" onClick={() => setCloudRegister((value) => !value)}>{cloudRegister ? "Already have an account? Sign in" : "New here? Create an account"}</button>
              </div>
            ) : (
              <div className="cloud-panel-content">
                <div className="cloud-account"><div className="avatar">{cloudSession.email?.slice(0, 1).toUpperCase()}</div><span><strong>{cloudSession.email}</strong><small>Connected · manual sync</small></span><button className="icon-button" title="Sign out" onClick={() => void cloudSignOut()}><LogOut size={15} /></button></div>
                <label>Workspace<select value={cloudWorkspaceId} onChange={(event) => setCloudWorkspaceId(event.target.value)}><option value="">Choose workspace</option>{cloudWorkspaces.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
                <div className="cloud-create-row"><input aria-label="New workspace name" value={cloudWorkspaceDraft} onChange={(event) => setCloudWorkspaceDraft(event.target.value)} placeholder="New workspace name" /><button disabled={cloudBusy || !cloudWorkspaceDraft.trim()} onClick={() => void cloudCreate("workspace", cloudWorkspaceDraft)}>Create</button></div>
                <label>Project<select value={cloudProjectId} onChange={(event) => setCloudProjectId(event.target.value)} disabled={!cloudWorkspaceId}><option value="">Choose project</option>{cloudProjects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
                <div className="cloud-create-row"><input aria-label="New project name" value={cloudProjectDraft} onChange={(event) => setCloudProjectDraft(event.target.value)} placeholder="New project name" /><button disabled={cloudBusy || !cloudWorkspaceId || !cloudProjectDraft.trim()} onClick={() => void cloudCreate("project", cloudProjectDraft)}>Create</button></div>
                <label>Collection<select value={cloudCollectionId} onChange={(event) => setCloudCollectionId(event.target.value)} disabled={!cloudProjectId}><option value="">Choose collection</option>{cloudCollections.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
                <div className="cloud-create-row"><input aria-label="New collection name" value={cloudCollectionDraft} onChange={(event) => setCloudCollectionDraft(event.target.value)} placeholder="New collection name" /><button disabled={cloudBusy || !cloudProjectId || !cloudCollectionDraft.trim()} onClick={() => void cloudCreate("collection", cloudCollectionDraft)}>Create</button></div>
                <div className="sync-preview-note"><ShieldCheck size={14} /><span>Secret-like headers and JSON fields are removed. Plain text bodies are omitted. Review this request locally before syncing.</span></div>
                {cloudNotice && <div className="cloud-success"><Check size={14} />{cloudNotice}</div>}
                <button className="cloud-primary" disabled={cloudBusy || !cloudCollectionId} onClick={() => void cloudSyncCurrentRequest()}><Cloud size={15} />{cloudBusy ? "Syncing…" : `Sync “${request.name}”`}</button>
              </div>
            )}
            {cloudError && <div className="cloud-error"><AlertCircle size={14} />{cloudError}</div>}
          </div>
        </div>
      )}
      {showGitPanel && (
        <div className="assistant-backdrop" onClick={() => setShowGitPanel(false)}>
          <div className="cloud-panel" onClick={(event) => event.stopPropagation()}>
            <header className="cloud-panel-header"><div><GitBranch size={17} /><span><strong>Git version control</strong><small>Local repository for your API project</small></span></div><button className="icon-button" onClick={() => setShowGitPanel(false)}><X size={16} /></button></header>
            <div className="cloud-panel-content">
              <div className="privacy-note"><ShieldCheck size={14} /><span>Git runs on the repository folder you select. Commit, pull, and push are explicit actions; credentials are handled by your Git installation.</span></div>
              <button className="outline-button" onClick={() => void runGit("choose")}><FolderOpen size={14} />{gitStatus?.repositoryPath ?? "Choose repository folder"}</button>
              {gitStatus && <><div className="git-summary"><strong>{gitStatus.branch}</strong><span>{gitStatus.changedFiles.length} changed files</span><code>{gitStatus.repositoryPath}</code></div>{gitStatus.changedFiles.length > 0 && <div className="git-file-list">{gitStatus.changedFiles.slice(0, 30).map((file) => <div key={file}><Code2 size={12} />{file}</div>)}</div>}
                {gitStatus.branch === "Not initialized" ? <button className="cloud-primary" disabled={gitBusy} onClick={() => void runGit("init")}>Initialize repository</button> : <>
                  <label>Commit message<input value={gitCommitMessage} onChange={(event) => setGitCommitMessage(event.target.value)} placeholder="Describe this change" /></label>
                  <button className="cloud-primary" disabled={gitBusy || !gitCommitMessage.trim() || gitStatus.changedFiles.length === 0} onClick={() => void runGit("commit")}>Commit all changes</button>
                  {gitStatus.hasRemote && <div className="git-actions"><button className="outline-button" disabled={gitBusy} onClick={() => void runGit("pull")}>Pull (fast forward)</button><button className="outline-button" disabled={gitBusy} onClick={() => void runGit("push")}>Push</button></div>}
                  {!gitStatus.hasRemote && <p className="git-hint">Add a remote with your system Git client to enable push and pull.</p>}
                </>}
              </>}
              {gitError && <div className="cloud-error"><AlertCircle size={14} />{gitError}</div>}
            </div>
          </div>
        </div>
      )}
      <AiCopilotDrawer
        open={showAssistant}
        onClose={() => setShowAssistant(false)}
        aiProvider={aiProvider}
        onProviderConfigured={setAiProvider}
        request={request}
        response={response}
        diagnosticSnapshot={diagnosticSnapshot}
        onPrepareSnapshot={prepareDiagnosis}
        onApplyRequestDraft={applyAiRequestDraft}
        onApplyTestsDraft={applyAiTestsDraft}
        onApplyDiagnosisAssertions={(items) => {
          const proposed = items.map((item) => ({
            id: uid(),
            name: item.name,
            type: "json_path" as const,
            path: item.path,
            operator: item.operator,
            expected: item.expected,
            enabled: true,
          }));
          setWorkspace((current) => ({
            ...current,
            assertionsByRequest: { ...current.assertionsByRequest, [request.id]: [...assertions, ...proposed] },
          }));
          setActiveTab("Tests");
          setShowAssistant(false);
        }}
        onApplyPatch={applyAiPatch}
      />
    </div>
  );
}
