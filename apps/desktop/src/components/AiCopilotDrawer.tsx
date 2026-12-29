import { useState } from "react";
import { Bot, LockKeyhole, MessageSquare, ShieldAlert, ShieldCheck, Sparkles, Wand2, X } from "lucide-react";
import { runStaticSecurityAudit } from "../../../../packages/request-core/security-audit";
import type {
  AiChatMessage,
  AiProviderKind,
  AiProviderStatus,
  ApiDiagnosis,
  ApiRequest,
  ApiResponse,
  DiagnosisInput,
  GeneratedRequestDraft,
  GeneratedTestsDraft,
  SecurityFinding,
} from "../../../../packages/request-core/types";

type AiTab = "diagnose" | "build" | "tests" | "security" | "mock" | "docs" | "chat";

interface Props {
  open: boolean;
  onClose: () => void;
  aiProvider: AiProviderStatus;
  onProviderConfigured: (status: AiProviderStatus) => void;
  request: ApiRequest;
  response: ApiResponse | null;
  diagnosticSnapshot: DiagnosisInput | null;
  onPrepareSnapshot: () => void;
  onApplyRequestDraft: (draft: GeneratedRequestDraft) => void;
  onApplyTestsDraft: (draft: GeneratedTestsDraft) => void;
  onApplyDiagnosisAssertions: (assertions: ApiDiagnosis["proposedAssertions"]) => void;
  onApplyPatch: (patch: NonNullable<ApiDiagnosis["proposedPatch"]>) => void;
}

const PROVIDER_DEFAULTS: Record<AiProviderKind, { endpoint: string; model: string }> = {
  openai_compatible: { endpoint: "https://api.openai.com/v1/chat/completions", model: "gpt-4o-mini" },
  anthropic: { endpoint: "https://api.anthropic.com/v1/messages", model: "claude-3-5-sonnet-latest" },
  gemini: { endpoint: "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent", model: "gemini-2.0-flash" },
  ollama: { endpoint: "http://127.0.0.1:11434/v1/chat/completions", model: "llama3.2" },
};

export function AiCopilotDrawer({
  open,
  onClose,
  aiProvider,
  onProviderConfigured,
  request,
  response,
  diagnosticSnapshot,
  onPrepareSnapshot,
  onApplyRequestDraft,
  onApplyTestsDraft,
  onApplyDiagnosisAssertions,
  onApplyPatch,
}: Props) {
  const [tab, setTab] = useState<AiTab>("diagnose");
  const [kind, setKind] = useState<AiProviderKind>(aiProvider.kind ?? "openai_compatible");
  const [endpoint, setEndpoint] = useState(aiProvider.endpoint ?? PROVIDER_DEFAULTS.openai_compatible.endpoint);
  const [model, setModel] = useState(aiProvider.model ?? PROVIDER_DEFAULTS.openai_compatible.model);
  const [apiKey, setApiKey] = useState("");
  const [showSetup, setShowSetup] = useState(!aiProvider.configured);

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [approved, setApproved] = useState(false);
  const [diagnosis, setDiagnosis] = useState<ApiDiagnosis | null>(null);

  const [buildPrompt, setBuildPrompt] = useState("");
  const [builtDraft, setBuiltDraft] = useState<GeneratedRequestDraft | null>(null);

  const [testsDraft, setTestsDraft] = useState<GeneratedTestsDraft | null>(null);
  const [securityFindings, setSecurityFindings] = useState<SecurityFinding[]>([]);

  const [mockPrompt, setMockPrompt] = useState("5 realistic users with id, name, email, role");
  const [mockFormat, setMockFormat] = useState<"json" | "csv">("json");
  const [mockOutput, setMockOutput] = useState("");

  const [docsOutput, setDocsOutput] = useState("");

  const [chatInput, setChatInput] = useState("");
  const [chatMessages, setChatMessages] = useState<AiChatMessage[]>([]);
  const [attachContext, setAttachContext] = useState(true);

  if (!open) return null;

  async function saveProvider() {
    if (!window.apiPilot) return;
    setBusy(true); setErr("");
    try {
      const status = await window.apiPilot.configureAiProvider({ kind, endpoint, model, apiKey });
      onProviderConfigured(status);
      setApiKey("");
      setShowSetup(false);
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not save provider"); }
    finally { setBusy(false); }
  }

  async function runDiagnose() {
    if (!window.apiPilot || !diagnosticSnapshot || !approved) return;
    setBusy(true); setErr("");
    try { setDiagnosis(await window.apiPilot.diagnose(diagnosticSnapshot)); }
    catch (e) { setErr(e instanceof Error ? e.message : "Diagnosis failed"); }
    finally { setBusy(false); }
  }

  async function runBuild() {
    if (!window.apiPilot || !buildPrompt.trim()) return;
    setBusy(true); setErr("");
    try { setBuiltDraft(await window.apiPilot.aiBuildRequest(buildPrompt)); }
    catch (e) { setErr(e instanceof Error ? e.message : "Request build failed"); }
    finally { setBusy(false); }
  }

  async function runGenerateTests() {
    if (!window.apiPilot || !diagnosticSnapshot) { onPrepareSnapshot(); return; }
    setBusy(true); setErr("");
    try { setTestsDraft(await window.apiPilot.aiGenerateTests(diagnosticSnapshot)); }
    catch (e) { setErr(e instanceof Error ? e.message : "Test generation failed"); }
    finally { setBusy(false); }
  }

  async function runSecurity(includeAi: boolean) {
    const staticFindings = runStaticSecurityAudit(request, response ?? undefined);
    setSecurityFindings(staticFindings);
    if (!includeAi || !window.apiPilot || !diagnosticSnapshot) return;
    setBusy(true); setErr("");
    try {
      const aiFindings = await window.apiPilot.aiSecurityAudit(diagnosticSnapshot);
      setSecurityFindings([...staticFindings, ...aiFindings]);
    } catch (e) { setErr(e instanceof Error ? e.message : "AI audit failed"); }
    finally { setBusy(false); }
  }

  async function runMock() {
    if (!window.apiPilot || !mockPrompt.trim()) return;
    setBusy(true); setErr("");
    try { setMockOutput(await window.apiPilot.aiGenerateMockData(mockPrompt, mockFormat)); }
    catch (e) { setErr(e instanceof Error ? e.message : "Mock generation failed"); }
    finally { setBusy(false); }
  }

  async function runDocs() {
    if (!window.apiPilot || !diagnosticSnapshot) { onPrepareSnapshot(); return; }
    setBusy(true); setErr("");
    try { setDocsOutput(await window.apiPilot.aiGenerateDocs(diagnosticSnapshot)); }
    catch (e) { setErr(e instanceof Error ? e.message : "Docs generation failed"); }
    finally { setBusy(false); }
  }

  async function sendChat() {
    if (!window.apiPilot || !chatInput.trim()) return;
    const next: AiChatMessage[] = [...chatMessages, { role: "user", content: chatInput.trim(), timestamp: new Date().toISOString() }];
    setChatMessages(next);
    setChatInput("");
    setBusy(true); setErr("");
    try {
      const ctx = attachContext && diagnosticSnapshot ? JSON.stringify(diagnosticSnapshot, null, 2) : undefined;
      const reply = await window.apiPilot.aiChat(next, ctx);
      setChatMessages([...next, { role: "assistant", content: reply, timestamp: new Date().toISOString() }]);
    } catch (e) { setErr(e instanceof Error ? e.message : "Chat failed"); }
    finally { setBusy(false); }
  }

  return (
    <div className="assistant-backdrop" onClick={onClose}>
      <div className="assistant-panel copilot-wide" onClick={(e) => e.stopPropagation()}>
        <div className="assistant-header">
          <div className="assistant-brand">
            <div><Sparkles size={16} /></div>
            <span>
              <strong>API Pilot AI Copilot</strong>
              <small>{aiProvider.configured ? `${aiProvider.kind ?? "openai"} · ${aiProvider.model}` : "Setup required"}</small>
            </span>
          </div>
          <div style={{ display: "flex", gap: 4 }}>
            <button className="text-action" onClick={() => setShowSetup((v) => !v)}>{showSetup ? "Close setup" : "Provider"}</button>
            <button className="icon-button" onClick={onClose}><X size={16} /></button>
          </div>
        </div>

        {showSetup || !aiProvider.configured ? (
          <div className="assistant-content" style={{ paddingTop: 24, alignItems: "stretch", textAlign: "left" }}>
            <div className="ai-provider-form">
              <label>Provider
                <select className="compact-select" value={kind} onChange={(e) => {
                  const nextKind = e.target.value as AiProviderKind;
                  setKind(nextKind);
                  setEndpoint(PROVIDER_DEFAULTS[nextKind].endpoint);
                  setModel(PROVIDER_DEFAULTS[nextKind].model);
                }}>
                  <option value="openai_compatible">OpenAI-compatible (OpenAI, Groq, OpenRouter)</option>
                  <option value="anthropic">Anthropic (Claude)</option>
                  <option value="gemini">Google Gemini</option>
                  <option value="ollama">Ollama (Local, no key)</option>
                </select>
              </label>
              <label>Endpoint<input value={endpoint} onChange={(e) => setEndpoint(e.target.value)} /></label>
              <label>Model<input value={model} onChange={(e) => setModel(e.target.value)} /></label>
              {kind !== "ollama" && <label>API key<input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="Encrypted via OS safeStorage" autoComplete="off" /></label>}
              {err && <div className="cloud-error" style={{ margin: 0 }}>{err}</div>}
              <button className="assistant-action" disabled={busy || (kind !== "ollama" && apiKey.length < 8)} onClick={() => void saveProvider()}>
                {busy ? "Saving…" : "Save provider securely"}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="ai-tab-bar">
              {([
                ["diagnose", "Diagnose"],
                ["build", "Build"],
                ["tests", "Tests"],
                ["security", "Security"],
                ["mock", "Mock data"],
                ["docs", "Docs"],
                ["chat", "Chat"],
              ] as const).map(([id, label]) => (
                <button key={id} className={tab === id ? "active" : ""} onClick={() => { setTab(id); setErr(""); }}>{label}</button>
              ))}
            </div>

            <div className="assistant-content copilot-scroll">
              {err && <div className="cloud-error" style={{ margin: "0 0 8px", width: "100%" }}>{err}</div>}

              {tab === "diagnose" && (
                <div className="diagnostic-review">
                  {!diagnosticSnapshot && !diagnosis && (
                    <>
                      <div className="assistant-empty-icon" style={{ margin: "12px auto" }}><Bot size={22} /></div>
                      <div className="privacy-note"><LockKeyhole size={14} /><span>All secrets are redacted. Review the snapshot before sending it to {aiProvider.model}.</span></div>
                      <button className="assistant-action" disabled={!response} onClick={() => { onPrepareSnapshot(); setApproved(false); setDiagnosis(null); }}>
                        <Sparkles size={14} /> {response ? "Prepare redacted snapshot" : "Send a request first"}
                      </button>
                    </>
                  )}
                  {diagnosticSnapshot && !diagnosis && (
                    <>
                      <strong>Review redacted snapshot</strong>
                      <pre>{JSON.stringify(diagnosticSnapshot, null, 2)}</pre>
                      <label className="approval-check"><input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} /> I approve sending this redacted snapshot to {aiProvider.model}.</label>
                      <button className="assistant-action" disabled={!approved || busy} onClick={() => void runDiagnose()}><Sparkles size={14} /> {busy ? "Analyzing…" : "Diagnose response"}</button>
                    </>
                  )}
                  {diagnosis && (
                    <div className="diagnosis-result">
                      <span className="diagnosis-category">{diagnosis.category.replaceAll("_", " ")}</span>
                      <strong>{diagnosis.summary}</strong>
                      <section><b>Evidence</b>{diagnosis.evidence.map((i, idx) => <p key={idx}>• {i}</p>)}</section>
                      <section><b>Possible causes</b>{diagnosis.possibleCauses.map((i, idx) => <p key={idx}>• {i}</p>)}</section>
                      <section><b>Next steps</b>{diagnosis.nextSteps.map((i, idx) => <p key={idx}>• {i}</p>)}</section>
                      {diagnosis.proposedAssertions.length > 0 && (
                        <button className="assistant-action" onClick={() => onApplyDiagnosisAssertions(diagnosis.proposedAssertions)}>
                          Add {diagnosis.proposedAssertions.length} proposed assertions
                        </button>
                      )}
                      {diagnosis.proposedPatch && (
                        <button className="outline-button" onClick={() => onApplyPatch(diagnosis.proposedPatch!)}>
                          <Wand2 size={13} /> Apply proposed fix: {diagnosis.proposedPatch.reason}
                        </button>
                      )}
                      <button className="text-action" onClick={() => { setDiagnosis(null); setApproved(false); }}>New diagnosis</button>
                    </div>
                  )}
                </div>
              )}

              {tab === "build" && (
                <div className="diagnostic-review">
                  <strong>Natural language → API request</strong>
                  <p>Describe the endpoint, method, headers, or paste docs.</p>
                  <textarea className="copilot-textarea" value={buildPrompt} onChange={(e) => setBuildPrompt(e.target.value)} placeholder="POST to {{baseUrl}}/orders with JSON body containing itemId and quantity 2" />
                  <button className="assistant-action" disabled={busy || !buildPrompt.trim()} onClick={() => void runBuild()}>
                    <Wand2 size={14} /> {busy ? "Generating…" : "Generate request"}
                  </button>
                  {builtDraft && (
                    <>
                      <pre>{JSON.stringify(builtDraft, null, 2)}</pre>
                      <button className="assistant-action" onClick={() => { onApplyRequestDraft(builtDraft); onClose(); }}>Apply to new request tab</button>
                    </>
                  )}
                </div>
              )}

              {tab === "tests" && (
                <div className="diagnostic-review">
                  <strong>AI test &amp; script generator</strong>
                  <p>Generates deterministic JSON assertions and a Postman-compatible <code>pm.test()</code> script.</p>
                  <button className="assistant-action" disabled={busy || !response} onClick={() => void runGenerateTests()}>
                    <Sparkles size={14} /> {busy ? "Generating…" : diagnosticSnapshot ? "Generate tests from snapshot" : "Prepare snapshot"}
                  </button>
                  {testsDraft && (
                    <>
                      <pre>{testsDraft.script || JSON.stringify(testsDraft.assertions, null, 2)}</pre>
                      <button className="assistant-action" onClick={() => { onApplyTestsDraft(testsDraft); onClose(); }}>
                        Apply {testsDraft.assertions.length} assertions &amp; script
                      </button>
                    </>
                  )}
                </div>
              )}

              {tab === "security" && (
                <div className="diagnostic-review">
                  <strong>Security &amp; best-practice audit</strong>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button className="outline-button" onClick={() => void runSecurity(false)}><ShieldAlert size={13} /> Static scan (local)</button>
                    <button className="assistant-action" style={{ marginTop: 0 }} disabled={busy || !diagnosticSnapshot} onClick={() => void runSecurity(true)}><Sparkles size={13} /> {busy ? "Scanning…" : "Deep AI audit"}</button>
                  </div>
                  {securityFindings.map((f) => (
                    <div key={f.id} className={`sec-finding sev-${f.severity}`}>
                      <span className="sec-sev">{f.severity} · {f.source}</span>
                      <strong>{f.title}</strong>
                      <p>{f.description}</p>
                      <small>Fix: {f.recommendation}</small>
                    </div>
                  ))}
                </div>
              )}

              {tab === "mock" && (
                <div className="diagnostic-review">
                  <strong>Mock data generator</strong>
                  <textarea className="copilot-textarea" value={mockPrompt} onChange={(e) => setMockPrompt(e.target.value)} />
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <select className="compact-select" value={mockFormat} onChange={(e) => setMockFormat(e.target.value as "json" | "csv")}>
                      <option value="json">JSON</option>
                      <option value="csv">CSV</option>
                    </select>
                    <button className="assistant-action" style={{ marginTop: 0 }} disabled={busy} onClick={() => void runMock()}>
                      {busy ? "Generating…" : "Generate mock data"}
                    </button>
                  </div>
                  {mockOutput && <pre>{mockOutput}</pre>}
                </div>
              )}

              {tab === "docs" && (
                <div className="diagnostic-review">
                  <strong>AI documentation writer</strong>
                  <button className="assistant-action" disabled={busy || !response} onClick={() => void runDocs()}>
                    <Sparkles size={14} /> {busy ? "Writing…" : diagnosticSnapshot ? "Generate Markdown docs" : "Prepare snapshot"}
                  </button>
                  {docsOutput && <pre style={{ whiteSpace: "pre-wrap" }}>{docsOutput}</pre>}
                </div>
              )}

              {tab === "chat" && (
                <div className="chat-wrap">
                  <div className="chat-messages">
                    {chatMessages.length === 0 && <div className="muted-empty" style={{ minHeight: 80 }}><MessageSquare size={16} style={{ marginRight: 6 }} /> Ask anything about this API.</div>}
                    {chatMessages.map((m, i) => (
                      <div key={i} className={`chat-bubble chat-${m.role}`}>
                        <strong>{m.role === "user" ? "You" : "API Pilot AI"}</strong>
                        <p>{m.content}</p>
                      </div>
                    ))}
                  </div>
                  <label className="approval-check" style={{ marginBottom: 6 }}>
                    <input type="checkbox" checked={attachContext} onChange={(e) => setAttachContext(e.target.checked)} />
                    Attach redacted snapshot context
                  </label>
                  <div className="cloud-create-row" style={{ marginTop: 0 }}>
                    <input placeholder="Ask a follow-up question…" value={chatInput} onChange={(e) => setChatInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void sendChat(); }} />
                    <button disabled={busy || !chatInput.trim()} onClick={() => void sendChat()}>{busy ? "…" : "Send"}</button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        <div className="assistant-footer"><ShieldCheck size={13} /> Privacy-first · Redacted before remote calls</div>
      </div>
    </div>
  );
}
