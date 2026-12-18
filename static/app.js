
import { createAuthClient } from "https://esm.sh/@neon/auth";

const AUTH_BASE_URL =
  "https://ep-round-forest-bfrhzect.neonauth.c-5.us-west-2.aws.neon.tech/neondb/auth";

const authClient = createAuthClient(AUTH_BASE_URL);

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

let latestResult = null;
let performanceChart = null;
let pendingVerificationEmail = "";

const names = {
  dashboard: "Overview",
  analyze: "Analyze student",
  records: "Student records",
  planner: "Study planner"
};

// ---------------- AUTHENTICATION ----------------

function showAuthForm(mode) {
  $("#login-form").hidden = mode !== "login";
  $("#signup-form").hidden = mode !== "signup";
  $("#verify-form").hidden = mode !== "verify";

  $("#auth-message").classList.remove("show");
  $("#auth-message").textContent = "";

  const headings = {
    login: ["Welcome back.", "Sign in to access your student performance dashboard."],
    signup: ["Create your account.", "Join Neura and manage your academic workspace."],
    verify: ["Check your email.", "Enter the verification code sent to your email address."]
  };

  $("#auth-title").textContent = headings[mode][0];
  $("#auth-description").textContent = headings[mode][1];
}

function showAuthMessage(message) {
  const box = $("#auth-message");
  box.textContent = message;
  box.classList.add("show");
}

function setFormBusy(form, busy, buttonText) {
  const button = form.querySelector('button[type="submit"]');

  if (!button) return;

  if (busy) {
    button.dataset.originalText = button.textContent;
    button.disabled = true;
    button.textContent = buttonText;
  } else {
    button.disabled = false;
    button.textContent = button.dataset.originalText || button.textContent;
  }
}

function getErrorMessage(error) {
  return error?.message || error?.error?.message || "Something went wrong. Please try again.";
}

async function getAccessToken() {
  const result = await authClient.token();

  if (result.error) {
    throw new Error(getErrorMessage(result.error));
  }

  const token = result.data?.token;

  if (!token) {
    throw new Error("Your session has expired. Please sign in again.");
  }

  return token;
}

async function finishLogin() {
  const sessionResult = await authClient.getSession();

  if (sessionResult.error) {
    throw new Error(getErrorMessage(sessionResult.error));
  }

  const sessionData = sessionResult.data;
  const user =
    sessionData?.user ||
    sessionData?.session?.user ||
    null;

  await getAccessToken();

  document.body.classList.add("authenticated");

  const profile = $(".profile");

  if (profile && user) {
    profile.querySelector("strong").textContent =
      user.name || user.email || "Neura user";

    profile.querySelector("small").textContent =
      user.email || "Student workspace";

    profile.querySelector(".avatar").textContent =
      (user.name || user.email || "N")
        .split(/\s+/)
        .map(part => part[0])
        .join("")
        .slice(0, 2)
        .toUpperCase();
  }

  addLogoutButton();

  await loadOverview();
}

function addLogoutButton() {
  if ($("#logout-button")) return;

  const button = document.createElement("button");
  button.id = "logout-button";
  button.className = "record-action";
  button.textContent = "Sign out";

  $(".top-actions").append(button);

  button.addEventListener("click", async () => {
    button.disabled = true;

    try {
      await authClient.signOut();

      document.body.classList.remove("authenticated");

      $("#logout-button")?.remove();

      showAuthForm("login");

      $("#login-password").value = "";

    } catch (error) {
      toast(getErrorMessage(error));
      button.disabled = false;
    }
  });
}

$("#show-signup").addEventListener("click", () => {
  showAuthForm("signup");
});

$("#show-login").addEventListener("click", () => {
  showAuthForm("login");
});

$("#login-form").addEventListener("submit", async event => {
  event.preventDefault();

  const form = event.currentTarget;
  setFormBusy(form, true, "Signing in...");

  try {
    const email = $("#login-email").value.trim();
    const password = $("#login-password").value;

    const result = await authClient.signIn.email({
      email,
      password
    });

    if (result.error) {
      throw new Error(getErrorMessage(result.error));
    }

    await finishLogin();

  } catch (error) {
    showAuthMessage(getErrorMessage(error));
  } finally {
    setFormBusy(form, false);
  }
});

$("#signup-form").addEventListener("submit", async event => {
  event.preventDefault();

  const form = event.currentTarget;
  setFormBusy(form, true, "Creating account...");

  try {
    const name = $("#signup-name").value.trim();
    const email = $("#signup-email").value.trim();
    const password = $("#signup-password").value;

    const result = await authClient.signUp.email({
      name,
      email,
      password
    });

    if (result.error) {
      throw new Error(getErrorMessage(result.error));
    }

    pendingVerificationEmail = email;

    showAuthForm("verify");

    showAuthMessage(
      `A verification code has been sent to ${email}. Check your inbox.`
    );

  } catch (error) {
    showAuthMessage(getErrorMessage(error));
  } finally {
    setFormBusy(form, false);
  }
});

$("#verify-form").addEventListener("submit", async event => {
  event.preventDefault();

  const form = event.currentTarget;
  setFormBusy(form, true, "Verifying...");

  try {
    const otp = $("#verify-code").value.trim();

    const result = await authClient.emailOtp.verifyEmail({
      email: pendingVerificationEmail,
      otp
    });

    if (result.error) {
      throw new Error(getErrorMessage(result.error));
    }

    await finishLogin();

  } catch (error) {
    showAuthMessage(getErrorMessage(error));
  } finally {
    setFormBusy(form, false);
  }
});

$("#resend-code").addEventListener("click", async () => {
  try {
    const result = await authClient.emailOtp.sendVerificationOtp({
      email: pendingVerificationEmail,
      type: "email-verification"
    });

    if (result.error) {
      throw new Error(getErrorMessage(result.error));
    }

    showAuthMessage("A new verification code has been sent.");

  } catch (error) {
    showAuthMessage(getErrorMessage(error));
  }
});

async function restoreSession() {
  try {
    const result = await authClient.getSession();

    if (result.error) {
      throw new Error(getErrorMessage(result.error));
    }

    const sessionData = result.data;
    const session =
      sessionData?.session ||
      sessionData;

    if (session?.user || sessionData?.user) {
      await finishLogin();
    } else {
      showAuthForm("login");
    }

  } catch (error) {
    console.error("Session restoration:", error);
    showAuthForm("login");
  }
}

// ---------------- API CONNECTION ----------------

async function api(url, opts = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(opts.headers || {})
  };

  if (
    url.startsWith("/api/overview") ||
    url.startsWith("/api/students")
  ) {
    const token = await getAccessToken();
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(url, {
    ...opts,
    headers
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || "Something went wrong.");
  }

  return data;
}

// ---------------- DASHBOARD ----------------

function toast(message) {
  const element = $("#toast");
  element.textContent = message;
  element.classList.add("show");

  clearTimeout(window.toastTimer);

  window.toastTimer = setTimeout(
    () => element.classList.remove("show"),
    3000
  );
}

function go(page) {
  $$(".page").forEach(p =>
    p.classList.toggle("active", p.id === `page-${page}`)
  );

  $$(".nav-item").forEach(button =>
    button.classList.toggle("active", button.dataset.page === page)
  );

  $("#crumb").textContent = names[page] || "Overview";

  window.scrollTo({ top: 0, behavior: "smooth" });

  if (page === "records") loadRecords();
}

$$(".nav-item").forEach(button =>
  button.addEventListener("click", () => go(button.dataset.page))
);

$$("[data-go]").forEach(button =>
  button.addEventListener("click", () => go(button.dataset.go))
);

function animateNumber(element, target, suffix = "") {
  const start = 0;
  const duration = 700;
  const begin = performance.now();

  function frame(now) {
    const progress = Math.min(1, (now - begin) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);

    element.textContent =
      (Math.round((start + (target - start) * eased) * 10) / 10) + suffix;

    if (progress < 1) requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

async function loadOverview() {
  try {
    const data = await api("/api/overview");

    $$("[data-count]").forEach(element => {
      const key = element.dataset.count;
      animateNumber(element, Number(data[key] || 0));
    });

    const rows = data.students || [];

    $("#recent-table").innerHTML =
      renderTable(rows.slice(-5).reverse(), true);

    const chart = $("#performanceChart");

    if (performanceChart) performanceChart.destroy();

    performanceChart = new Chart(chart, {
      type: "line",
      data: {
        labels: rows.map(row => row.name).slice(-7),
        datasets: [
          {
            label: "Average marks",
            data: rows.map(row => Number(row.average_marks)).slice(-7),
            borderColor: "#a78bfa",
            backgroundColor: "rgba(167,139,250,.12)",
            fill: true,
            tension: .4,
            pointRadius: 4,
            pointBackgroundColor: "#bda8ff"
          },
          {
            label: "Attendance",
            data: rows.map(row => Number(row.attendance)).slice(-7),
            borderColor: "#63d9ff",
            backgroundColor: "rgba(99,217,255,.06)",
            fill: false,
            tension: .4,
            pointRadius: 3,
            pointBackgroundColor: "#63d9ff"
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "#171a2d",
            borderColor: "#ffffff20",
            borderWidth: 1,
            titleColor: "#fff",
            bodyColor: "#c5cce5"
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: "#858eac", font: { size: 9 } },
            border: { display: false }
          },
          y: {
            min: 0,
            max: 100,
            grid: { color: "rgba(155,165,214,.09)" },
            ticks: {
              color: "#858eac",
              font: { size: 9 },
              callback: value => value + "%"
            },
            border: { display: false }
          }
        }
      }
    });

  } catch (error) {
    toast(error.message);
  }
}

function renderTable(rows, compact = false) {
  if (!rows.length) {
    return `<div class="empty-state">
      No saved student records yet.
      Analyze a student and save the result to see it here.
    </div>`;
  }

  return `<div class="table-wrap">
    <table>
      <thead>
        <tr>
          <th>Student</th>
          <th>Average</th>
          <th>Attendance</th>
          <th>Status</th>
          ${compact ? "" : "<th>Roll no.</th><th>Actions</th>"}
        </tr>
      </thead>
      <tbody>
        ${rows.map(row => {
          const status = row.status || row.performance_status || "—";
          const average = Number(row.average_marks) || 0;
          const attendance = Number(row.attendance) || 0;

          return `<tr>
            <td>
              <div class="student-cell">
                <span class="student-mini">
                  ${esc((row.name || row.student_name || "?")
                    .split(/\s+/)
                    .map(s => s[0])
                    .join("")
                    .slice(0, 2)
                    .toUpperCase())}
                </span>
                <span>${esc(row.name || row.student_name || "Student")}</span>
              </div>
            </td>
            <td>${average.toFixed(1)}%</td>
            <td>${attendance}%</td>
            <td>
              <span class="status-pill ${
                status === "Good" || status === "Excellent" ? "good" :
                status === "Average" ? "average" :
                status === "Needs Improvement" ? "needs" : ""
              }">${esc(status)}</span>
            </td>
            ${compact ? "" : `
              <td>${esc(row.roll_no || "—")}</td>
              <td>
                <div class="record-actions">
                  <button class="record-action" data-record-action="view" data-id="${esc(row.id)}">View</button>
                  <button class="record-action" data-record-action="edit" data-id="${esc(row.id)}">Edit</button>
                  <button class="record-action danger" data-record-action="delete" data-id="${esc(row.id)}">Delete</button>
                </div>
              </td>
            `}
          </tr>`;
        }).join("")}
      </tbody>
    </table>
  </div>`;
}

// ---------------- STUDENT RECORDS ----------------

async function loadRecords() {
  try {
    const rows = await api("/api/students");
    $("#all-records").innerHTML = renderTable(rows.slice().reverse());

  } catch (error) {
    $("#all-records").innerHTML =
      `<div class="empty-state">${esc(error.message)}</div>`;
  }
}

$("#all-records").addEventListener("click", event => {
  const button = event.target.closest("[data-record-action]");

  if (button) {
    handleRecordAction(
      button.dataset.recordAction,
      button.dataset.id
    );
  }
});

async function handleRecordAction(action, id) {
  try {
    const rows = await api("/api/students");
    const record = rows.find(row => String(row.id) === String(id));

    if (!record) {
      toast("Student record not found.");
      return;
    }

    if (action === "view") {
      showRecordModal(record, false);
      return;
    }

    if (action === "edit") {
      showRecordModal(record, true);
      return;
    }

    if (action === "delete") {
      if (!confirm(`Delete ${record.name}'s record? This cannot be undone.`)) return;

      await api(`/api/students/${encodeURIComponent(id)}`, {
        method: "DELETE"
      });

      toast("Student record deleted.");

      await Promise.all([loadRecords(), loadOverview()]);
    }

  } catch (error) {
    toast(error.message);
  }
}

function showRecordModal(record, editable) {
  let modal = document.querySelector("#record-modal");

  if (!modal) {
    modal = document.createElement("div");
    modal.id = "record-modal";
    modal.className = "record-modal";

    modal.innerHTML = `
      <div class="record-modal-card" role="dialog" aria-modal="true"
           aria-labelledby="record-modal-title">
        <button type="button" class="modal-close" aria-label="Close">×</button>
        <div id="record-modal-content"></div>
      </div>`;

    document.body.append(modal);

    modal.addEventListener("click", event => {
      if (event.target === modal || event.target.closest(".modal-close")) {
        modal.classList.remove("show");
      }
    });
  }

  const content = modal.querySelector("#record-modal-content");

  let marks = {};

  try {
    marks = typeof record.marks === "string"
      ? JSON.parse(record.marks)
      : record.marks || {};
  } catch {
    marks = {};
  }

  const field = (label, key, value, type = "number", min = "0", max = "100", step = "1") =>
    `<label>${label}
      <input name="${key}" type="${type}" value="${esc(value)}"
        ${type === "number" ? `min="${min}" max="${max}" step="${step}"` : ""}
        ${editable ? "" : "readonly"}>
    </label>`;

  content.innerHTML = `
    <div class="eyebrow">SAVED STUDENT RECORD</div>
    <h2 id="record-modal-title">${editable ? "Edit student" : "Student marks"}</h2>
    <p class="modal-hint">
      ${editable
        ? "Update the details below. Average and recommendations will be recalculated."
        : "Saved marks and academic indicators."}
    </p>

    <form id="record-edit-form" data-id="${esc(record.id)}">
      ${field("Student name", "name", record.name, "text")}
      ${field("Roll number", "roll_no", record.roll_no || "—", "text")}
      ${field("Attendance (%)", "attendance", record.attendance)}
      ${field("Study hours / day", "study_hours", record.study_hours, "number", "0", "24", "0.5")}
      ${field("Assignment completion (%)", "assignment_completion", record.assignment_completion)}

      <div class="modal-subjects">
        <strong>Subject marks</strong>
        <div id="modal-mark-list">
          ${Object.entries(marks).map(([subject, score]) => `
            <div class="modal-mark-row">
              <label>Subject
                <input name="subject" value="${esc(subject)}"
                  ${editable ? "" : "readonly"} required>
              </label>
              <label>Marks / 100
                <input name="mark" type="number" min="0" max="100"
                  step="0.5" value="${esc(score)}"
                  ${editable ? "" : "readonly"} required>
              </label>
              ${editable ? `
                <button type="button" class="remove-subject modal-remove"
                  aria-label="Remove ${esc(subject)}">×</button>
              ` : ""}
            </div>
          `).join("")}
        </div>

        ${editable ? `
          <button type="button" class="record-action" id="modal-add-subject">
            + Add subject
          </button>
        ` : ""}
      </div>

      <div class="modal-footer">
        ${editable
          ? '<button class="primary-button" type="submit">Save changes <span>↗</span></button>'
          : '<button type="button" class="record-action modal-done">Close</button>'}
      </div>
    </form>`;

  modal.classList.add("show");

  modal.querySelector(".modal-done")?.addEventListener("click", () =>
    modal.classList.remove("show")
  );

  modal.querySelector("#modal-add-subject")?.addEventListener("click", () => {
    const row = document.createElement("div");
    row.className = "modal-mark-row";

    row.innerHTML = `
      <label>Subject
        <input name="subject" required placeholder="Subject name">
      </label>
      <label>Marks / 100
        <input name="mark" type="number" min="0" max="100"
          step="0.5" required placeholder="0">
      </label>
      <button type="button" class="remove-subject modal-remove"
        aria-label="Remove subject">×</button>`;

    modal.querySelector("#modal-mark-list").append(row);
  });

  modal.querySelector("#modal-mark-list").addEventListener("click", event => {
    if (event.target.closest(".modal-remove")) {
      const list = modal.querySelectorAll(".modal-mark-row");

      if (list.length <= 1) {
        toast("Keep at least one subject.");
        return;
      }

      event.target.closest(".modal-mark-row").remove();
    }
  });

  modal.querySelector("#record-edit-form").addEventListener("submit", async event => {
    event.preventDefault();

    const form = event.currentTarget;
    const get = name => form.elements.namedItem(name);

    const subjectInputs = [...form.querySelectorAll('input[name="subject"]')];
    const markInputs = [...form.querySelectorAll('input[name="mark"]')];

    const newMarks = {};

    for (let i = 0; i < subjectInputs.length; i++) {
      const subject = subjectInputs[i].value.trim();
      const value = markInputs[i].value;

      if (!subject || value === "" || Number(value) < 0 || Number(value) > 100) {
        toast("Enter a subject and marks from 0 to 100.");
        return;
      }

      if (Object.keys(newMarks).some(key => key.toLowerCase() === subject.toLowerCase())) {
        toast("Subject names must be unique.");
        return;
      }

      newMarks[subject] = Number(value);
    }

    const payload = {
      name: get("name").value,
      roll_no: get("roll_no").value,
      attendance: Number(get("attendance").value),
      study_hours: Number(get("study_hours").value),
      assignment_completion: Number(get("assignment_completion").value),
      marks: newMarks
    };

    const save = form.querySelector('button[type="submit"]');
    save.disabled = true;

    try {
      await api(`/api/students/${encodeURIComponent(record.id)}`, {
        method: "PUT",
        body: JSON.stringify(payload)
      });

      modal.classList.remove("show");
      toast("Record updated and performance recalculated.");

      await Promise.all([loadRecords(), loadOverview()]);

    } catch (error) {
      toast(error.message);

    } finally {
      save.disabled = false;
    }
  });
}

// ---------------- UTILITIES ----------------

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[character]));
}

// ---------------- ANALYSIS FORM ----------------

$("#attendance").addEventListener("input", event =>
  $("#attendance-value").textContent = event.target.value + "%"
);

$("#study-hours").addEventListener("input", event =>
  $("#hours-value").textContent = event.target.value + " hrs"
);

$("#assignment").addEventListener("input", event =>
  $("#assignment-value").textContent = event.target.value + "%"
);

$("#minutes").addEventListener("input", event =>
  $("#minutes-value").textContent = event.target.value + " min"
);

$("#add-subject").addEventListener("click", () => {
  const row = document.createElement("div");
  row.className = "subject-row";

  row.innerHTML = `
    <input aria-label="Subject name" placeholder="Subject name">
    <div class="mark-input">
      <input aria-label="Marks" type="number" min="0" max="100" placeholder="0">
      <span>/100</span>
    </div>
    <button type="button" class="remove-subject" title="Remove subject">×</button>`;

  $("#subject-list").append(row);
  row.querySelector("input").focus();
});

$("#subject-list").addEventListener("click", event => {
  if (event.target.closest(".remove-subject")) {
    if ($$(".subject-row").length <= 1) {
      toast("Keep at least one subject.");
      return;
    }

    event.target.closest(".subject-row").remove();
  }
});

$("#analyze-form").addEventListener("submit", async event => {
  event.preventDefault();

  const marks = {};
  let valid = true;

  $$(".subject-row").forEach(row => {
    const inputs = row.querySelectorAll("input");
    const name = inputs[0].value.trim();
    const value = inputs[1].value;

    if (!name || value === "" || Number(value) < 0 || Number(value) > 100) {
      valid = false;
      return;
    }

    marks[name] = Number(value);
  });

  if (!valid || !Object.keys(marks).length) {
    toast("Add a subject name and marks from 0 to 100 for every row.");
    return;
  }

  const button = event.submitter;
  button.disabled = true;
  button.innerHTML = 'Analyzing signals <span class="loading-dots">···</span>';

  try {
    const result = await api("/api/analyze", {
      method: "POST",
      body: JSON.stringify({
        name: $("#student-name").value,
        roll_no: $("#roll-no").value,
        attendance: Number($("#attendance").value),
        study_hours: Number($("#study-hours").value),
        assignment_completion: Number($("#assignment").value),
        marks
      })
    });

    latestResult = {
      ...result,
      roll_no: $("#roll-no").value
    };

    renderResult(latestResult);
    toast("Analysis complete — insights generated.");

  } catch (error) {
    toast(error.message);

  } finally {
    button.disabled = false;
    button.innerHTML = '✧ &nbsp; Analyze performance <span>↗</span>';
  }
});

function renderResult(result) {
  const score = Number(result.average_marks) || 0;
  const strengths = result.strengths || [];
  const weak = result.weak_subjects || [];
  const recommendations = result.recommendations || [];
  const rules = result.triggered_rules || [];

  $("#result-panel").innerHTML = `
    <div class="result-head">
      <div>
        <div class="eyebrow">ANALYSIS COMPLETE</div>
        <h3>${esc(result.student.name)}</h3>
        <span class="result-status">${esc(result.status)}</span>
      </div>
      <div class="score-circle" style="--score:${score}%">
        <strong>${score.toFixed(0)}<small>%</small></strong>
      </div>
    </div>

    <div class="result-section">
      <h4>Subject signals</h4>
      <div class="subject-chips">
        ${Object.entries(result.student.marks).map(([name, mark]) => `
          <span class="subject-chip ${mark < 40 ? "weak" : ""}">
            ${esc(name)} · ${mark}/100
          </span>
        `).join("")}
      </div>
      <div class="mini-stat">
        <span class="mini-stat-icon">✦</span>
        <div>
          <strong>
            ${strengths.length
              ? `Strength: ${esc(strengths.join(", "))}`
              : "Strengths are still developing"}
          </strong>
          <small>
            ${weak.length
              ? `Focus area: ${esc(weak.join(", "))}`
              : "No subject below 40 marks in this analysis."}
          </small>
        </div>
      </div>
    </div>

    <div class="result-section">
      <h4>Personalized recommendations</h4>
      ${recommendations.map(item => `
        <div class="recommendation">
          <span>✧</span>
          <p>${esc(item)}</p>
        </div>
      `).join("")}
    </div>

    <div class="result-section">
      <h4>Why these insights? <span class="muted">· ${rules.length} rules triggered</span></h4>
      ${rules.length
        ? rules.map(item => `
          <div class="rule-item">
            <strong>${esc(item.name || item.id)}</strong>
            <p>${esc(item.reason || "This rule matched the submitted academic indicators.")}</p>
          </div>
        `).join("")
        : `<div class="rule-item">
            <strong>No alert rules triggered</strong>
            <p>The submitted values did not match any alert conditions.
            General study guidance is still available.</p>
          </div>`}
    </div>

    <button class="save-button" id="save-result">
      ＋ &nbsp; Save to student records
    </button>`;

  $("#save-result").addEventListener("click", saveResult);

  $("#result-panel").scrollIntoView({
    behavior: "smooth",
    block: "nearest"
  });
}

async function saveResult() {
  if (!latestResult) return;

  try {
    await api("/api/students", {
      method: "POST",
      body: JSON.stringify({
        result: latestResult,
        roll_no: latestResult.roll_no
      })
    });

    toast("Student saved to your records.");
    await loadOverview();

  } catch (error) {
    toast(error.message);
  }
}

// ---------------- STUDY PLANNER ----------------

$("#planner-form").addEventListener("submit", async event => {
  event.preventDefault();

  try {
    const subjects = $("#planner-subjects").value;

    const data = await api(
      "/api/study-plan?subjects=" +
      encodeURIComponent(subjects) +
      "&minutes=" +
      $("#minutes").value
    );

    $("#planner-output").innerHTML = data.map((row, index) => `
      <div class="plan-row" style="animation-delay:${index * 55}ms">
        <div class="plan-day">${row.day}</div>
        <div>
          <div class="plan-subject">${esc(row.subject)}</div>
          <div class="plan-task">${esc(row.task)}</div>
        </div>
        <div class="plan-time">◷ ${row.minutes} min</div>
      </div>
    `).join("");

    toast("Your weekly plan is ready.");

  } catch (error) {
    toast(error.message);
  }
});

// ---------------- AMBIENT ANIMATION ----------------

const canvas = $("#particles");
const ctx = canvas.getContext("2d");

let dots = [];

function resize() {
  canvas.width = innerWidth * devicePixelRatio;
  canvas.height = innerHeight * devicePixelRatio;

  ctx.setTransform(
    devicePixelRatio, 0,
    0, devicePixelRatio,
    0, 0
  );

  dots = Array.from({ length: 55 }, () => ({
    x: Math.random() * innerWidth,
    y: Math.random() * innerHeight,
    r: Math.random() * 1.5 + .3,
    v: Math.random() * .22 + .04,
    a: Math.random() * .4 + .12
  }));
}

function draw() {
  ctx.clearRect(0, 0, innerWidth, innerHeight);

  for (const particle of dots) {
    particle.y -= particle.v;

    if (particle.y < 0) {
      particle.y = innerHeight;
      particle.x = Math.random() * innerWidth;
    }

    ctx.beginPath();
    ctx.arc(
      particle.x,
      particle.y,
      particle.r,
      0,
      Math.PI * 2
    );

    ctx.fillStyle =
      `rgba(${Math.random() > .5 ? "164,139,250" : "99,217,255"},${particle.a})`;

    ctx.fill();
  }

  requestAnimationFrame(draw);
}

addEventListener("resize", resize);

resize();
draw();

restoreSession();
