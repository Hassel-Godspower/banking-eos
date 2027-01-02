(() => {
  const $ = (id) => document.getElementById(id);
  const state = { revision: null, operationId: null, approved: false, externalStepIds: [], approvalStatuses: new Map() };
  const result = $("result");
  const setResult = (message, kind = "") => { result.textContent = message; result.className = "result " + kind; };
  const token = () => $("accessToken").value.trim();
  const institutionId = () => $("institutionId").value.trim();
  const request = async (path, method = "GET", body) => {
    const headers = { Authorization: "Bearer " + token(), Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: "omit", cache: "no-store", redirect: "error" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Request failed with HTTP " + response.status);
    return data;
  };
  const setup = () => {
    let units, roles, modules;
    try { units = JSON.parse($("units").value); roles = JSON.parse($("roles").value); modules = JSON.parse($("modules").value); }
    catch { throw new Error("Organisation units, role profiles and modules must contain valid JSON."); }
    return {
      schemaVersion: "1.0",
      deploymentId: $("deploymentId").value.trim(),
      institutionId: institutionId(),
      legalName: $("legalName").value.trim(),
      displayName: $("displayName").value.trim(),
      institutionType: $("institutionType").value,
      jurisdiction: { countryCode: $("countryCode").value.trim().toUpperCase(), regulatoryRegions: $("regulatoryRegions").value.split(",").map(x => x.trim()).filter(Boolean) },
      localisation: { locale: $("locale").value.trim(), timeZone: $("timeZone").value.trim(), currency: $("currency").value.trim().toUpperCase() },
      organisationUnits: units,
      roleProfiles: roles,
      enabledModules: modules,
      identity: { mode: "local-bootstrap" },
      integrations: []
    };
  };
  const requireConnection = () => {
    if (!institutionId() || !token()) throw new Error("Enter your institution ID and BE-004 access token first.");
  };
  const approvalPath = () => "/api/installer/v1/institutions/" + encodeURIComponent(institutionId()) + "/provisioning/operations/" + encodeURIComponent(state.operationId) + "/approvals";
  const selectedExternalStepIds = () => [...$("externalStepList").querySelectorAll("input[type=checkbox]:checked")].map(input => input.value);
  const renderExternalSteps = () => {
    const root = $("externalStepList"); root.replaceChildren();
    $("externalApprovals").hidden = state.externalStepIds.length === 0;
    state.externalStepIds.forEach(stepId => {
      const label = document.createElement("label"); label.className = "approval-row";
      const checkbox = document.createElement("input"); checkbox.type = "checkbox"; checkbox.value = stepId;
      const title = document.createElement("span"); title.textContent = stepId;
      const status = document.createElement("small"); status.textContent = state.approvalStatuses.get(stepId) || "Not approved";
      label.append(checkbox, title, status); root.append(label);
    });
  };
  const refreshApprovalState = async () => {
    requireConnection(); state.operationId = $("operationId").value.trim();
    if (!state.operationId) throw new Error("Enter the operation ID first.");
    const result = await request(approvalPath());
    state.approvalStatuses = new Map(result.approvals.map(item => [item.stepId, item.status === "approved" ? "Approved by " + item.approvedBy : "Revoked by " + item.revokedBy]));
    renderExternalSteps();
  };
  $("saveDraft").addEventListener("click", async () => {
    try {
      requireConnection();
      const revision = Number($("revision").value);
      if (!Number.isSafeInteger(revision) || revision < 1) throw new Error("Revision must be a positive whole number.");
      const saved = await request("/api/installer/v1/institutions/" + encodeURIComponent(institutionId()) + "/configuration/drafts", "POST", { revision, setup: setup() });
      state.revision = saved.revision; state.approved = false;
      $("approveDraft").disabled = false; $("preparePlan").disabled = true;
      setResult("Draft saved in your customer-managed database.\nRevision: " + saved.revision + "\nSHA-256: " + saved.contentDigest, "success");
    } catch (error) { setResult(error.message, "error"); }
  });
  $("loadDraft").addEventListener("click", async () => {
    try {
      requireConnection();
      const revision = Number($("revision").value);
      if (!Number.isSafeInteger(revision) || revision < 1) throw new Error("Revision must be a positive whole number.");
      const saved = await request("/api/installer/v1/institutions/" + encodeURIComponent(institutionId()) + "/configuration/" + revision);
      const value = saved.content;
      $("deploymentId").value = value.deploymentId;
      $("legalName").value = value.legalName;
      $("displayName").value = value.displayName;
      $("institutionType").value = value.institutionType;
      $("countryCode").value = value.jurisdiction.countryCode;
      $("regulatoryRegions").value = value.jurisdiction.regulatoryRegions.join(", ");
      $("locale").value = value.localisation.locale;
      $("timeZone").value = value.localisation.timeZone;
      $("currency").value = value.localisation.currency;
      $("units").value = JSON.stringify(value.organisationUnits, null, 2);
      $("roles").value = JSON.stringify(value.roleProfiles, null, 2);
      $("modules").value = JSON.stringify(value.enabledModules, null, 2);
      state.revision = saved.revision;
      state.approved = saved.status === "approved";
      $("approveDraft").disabled = state.approved;
      $("preparePlan").disabled = !state.approved;
      setResult((state.approved ? "Approved configuration restored" : "Saved draft restored") + " from your customer-managed database.\nRevision: " + saved.revision + "\nSHA-256 verified: " + saved.contentDigest + (state.approved ? "\nApprover: " + saved.approvedBy : ""), "success");
    } catch (error) { setResult(error.message, "error"); }
  });
  $("approveDraft").addEventListener("click", async () => {
    try {
      requireConnection();
      if (!state.revision) throw new Error("Save a configuration draft first.");
      const approved = await request("/api/installer/v1/institutions/" + encodeURIComponent(institutionId()) + "/configuration/" + state.revision + "/approve", "POST", {});
      state.approved = true; $("preparePlan").disabled = false;
      setResult("Configuration approved.\nRevision: " + approved.revision + "\nApprover: " + approved.approvedBy + "\nDigest: " + approved.contentDigest, "success");
    } catch (error) { setResult(error.message, "error"); }
  });
  $("preparePlan").addEventListener("click", async () => {
    try {
      requireConnection();
      if (!state.approved || !state.revision) throw new Error("Approve the configuration revision first.");
      state.operationId = $("operationId").value.trim() || crypto.randomUUID();
      $("operationId").value = state.operationId;
      const plan = await request("/api/installer/v1/institutions/" + encodeURIComponent(institutionId()) + "/provisioning/operations", "POST", {
        revision: state.revision, operationId: state.operationId, plannedAt: new Date().toISOString()
      });
      $("refreshStatus").disabled = false;
      state.externalStepIds = plan.steps.filter(step => step.requiresExternalChangeApproval).map(step => step.id);
      state.approvalStatuses = new Map(); renderExternalSteps();
      if (state.externalStepIds.length) { try { await refreshApprovalState(); } catch (error) { $("approvalResult").textContent = error.message; } }
      setResult("Provisioning plan prepared and stored. No provider actions have been executed.\nOperation: " + plan.operationId + "\nSteps: " + plan.steps.map(x => x.id).join(", ") + "\nExternal approval required: " + plan.requiresApproval, "success");
    } catch (error) { setResult(error.message, "error"); }
  });
  $("refreshStatus").addEventListener("click", async () => {
    try {
      requireConnection();
      state.operationId = $("operationId").value.trim();
      if (!state.operationId) throw new Error("Enter an operation ID from a previously prepared plan.");
      const status = await request("/api/installer/v1/institutions/" + encodeURIComponent(institutionId()) + "/provisioning/operations/" + encodeURIComponent(state.operationId));
      setResult("Operation: " + status.operationId + "\nState: " + status.state + "\n" + status.steps.map(x => x.stepId + " — " + x.state + " (attempt " + x.attemptCount + ")").join("\n"), "success");
    } catch (error) { setResult(error.message, "error"); }
  });
  $("approveExternalSteps").addEventListener("click", async () => {
    try { const stepIds = selectedExternalStepIds(); if (!stepIds.length) throw new Error("Select at least one external step.");
      const result = await request(approvalPath(), "POST", { stepIds });
      $("approvalResult").textContent = "Approval recorded for: " + result.approvals.map(x => x.stepId).join(", "); await refreshApprovalState();
    } catch (error) { $("approvalResult").textContent = error.message; }
  });
  $("revokeExternalSteps").addEventListener("click", async () => {
    try { const stepIds = selectedExternalStepIds(); if (!stepIds.length) throw new Error("Select at least one external step.");
      const result = await request(approvalPath() + "/revoke", "POST", { stepIds });
      $("approvalResult").textContent = "Revocation recorded for: " + result.approvals.map(x => x.stepId).join(", "); await refreshApprovalState();
    } catch (error) { $("approvalResult").textContent = error.message; }
  });
  $("refreshApprovals").addEventListener("click", async () => {
    try { await refreshApprovalState(); $("approvalResult").textContent = "Approval state refreshed from the customer database."; }
    catch (error) { $("approvalResult").textContent = error.message; }
  });
  $("operationId").addEventListener("input", () => {
    $("refreshStatus").disabled = !$("operationId").value.trim();
  });
  $("institutionId").addEventListener("change", () => {
    state.revision = null; state.operationId = null; state.approved = false;
    state.externalStepIds = []; state.approvalStatuses = new Map();
    $("approveDraft").disabled = $("preparePlan").disabled = $("refreshStatus").disabled = true;
    renderExternalSteps();
    $("approvalResult").textContent = "Connect to an institution and prepare a plan to review approvals.";
  });
})();
