"use strict";
(() => {
  const buttons = document.querySelector("#metricButtons");
  const slider = document.createElement("span");
  slider.className = "metric-slider";
  slider.setAttribute("aria-hidden", "true");
  buttons.prepend(slider);
  new ResizeObserver(syncMetricSlider).observe(buttons);
  syncMetricSlider();
  const form = document.querySelector("#remarkForm"), input = document.querySelector("#remarkText");
  document.querySelector("#remarkDate").onchange = event => {
    remarkDate = event.target.value || localDateKey();
    const patient = patients.find(item => item.id === selected);
    if (patient) renderRemarks(patient);
  };
  input.oninput = () => {
    if (!selected) return;
    const day = document.querySelector("#remarkDate").value || localDateKey();
    const patient = patients.find(item => item.id === selected);
    const saved = (patient?.remarks || []).find(item => item.date === day);
    const key = remarkDraftKey(selected, day);
    if (input.value === (saved?.text || "")) remarkDrafts.delete(key); else remarkDrafts.set(key, input.value);
    document.querySelector("#remarkSaveStatus").textContent = remarkDrafts.has(key) ? "尚未保存" : saved ? "已保存" : "";
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const id = selected, day = document.querySelector("#remarkDate").value, text = input.value;
    if (!id) return;
    const button = document.querySelector("#saveRemark");
    button.disabled = true;
    document.querySelector("#remarkSaveStatus").textContent = "正在保存…";
    try {
      const result = await api("/api/patients/" + encodeURIComponent(id) + "/remarks/" + encodeURIComponent(day), { method: "PUT", body: JSON.stringify({ text }) });
      const patient = patients.find(item => item.id === id);
      if (patient) patient.remarks = result.remarks;
      const key = remarkDraftKey(id, day);
      if (remarkDrafts.get(key) === text) remarkDrafts.delete(key);
      if (patient && selected === id) renderRemarks(patient);
      toast("备注已保存");
    } catch (error) {
      if (selected === id) document.querySelector("#remarkSaveStatus").textContent = "保存失败，内容尚未保存";
      toast(error.message || "备注保存失败");
    } finally { button.disabled = false; }
  };
  document.querySelector("#remarkHistory").onclick = event => {
    const button = event.target.closest("[data-edit-remark]");
    if (!button) return;
    remarkDate = button.dataset.editRemark;
    const patient = patients.find(item => item.id === selected);
    if (patient) renderRemarks(patient);
    form.scrollIntoView({ behavior: "smooth", block: "center" });
    input.focus({ preventScroll: true });
  };
  window.addEventListener("beforeunload", event => {
    if (remarkDrafts.size) { event.preventDefault(); event.returnValue = ""; }
  });
  const dialog = document.querySelector("#resultReportDialog");
  let reportPatientId = "";
  document.querySelector("#closeResultReport").onclick = () => { dialog.hidden = true; };
  dialog.onclick = event => { if (event.target === dialog) dialog.hidden = true; };
  document.querySelector("#resultReportEmr").onclick = async () => {
    try {
      if (!window.residentView?.openEmr) throw Error("请在桌面软件中打开 EMR 系统");
      await window.residentView.openEmr(reportPatientId);
    } catch (error) { toast(error.message || "无法打开 EMR 系统"); }
  };
  document.querySelector("#resultNotificationList").addEventListener("click", async event => {
    const button = event.target.closest("[data-result-open],[data-result-pacs]");
    if (!button) return;
    const found = findResultNotification(button);
    if (!found.patient || !found.event) return toast("未找到对应检查记录");
    if (button.dataset.resultPacs) {
      const url = found.event.pacsUrl;
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== "http:" || parsed.hostname !== "192.192.1.91" || parsed.pathname !== "/webpacs/2dimage/" || !/^\d{8,}$/.test(parsed.searchParams.get("checkserialnum") || "")) throw Error("影像地址无效");
        if (window.residentView?.openPacs) await window.residentView.openPacs(url); else window.open(url, "_blank", "noopener");
      } catch (error) { toast(error.message || "无法打开影像"); }
      return;
    }
    reportPatientId = found.patient.id;
    document.querySelector("#resultReportTitle").textContent = found.event.name || "检查报告";
    document.querySelector("#resultReportMeta").textContent = [found.patient.name, cmisLocationLabel(found.patient), resultTime(found.event.eventDate)].filter(Boolean).join(" · ");
    document.querySelector("#resultReportText").textContent = imagingText(found.event.imaging || {}) || found.event.imaging?.pendingResultStatus || "尚无报告正文，可打开 EMR 系统查看。";
    dialog.hidden = false;
  });
})();
