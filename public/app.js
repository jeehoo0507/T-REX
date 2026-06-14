const state = {
  tab: "problems",
  authMode: "login",
  me: null,
  ranks: [],
  languages: [],
  selectedLanguage: getCookie("tirano_language") || "c",
  problems: [],
  categories: [],
  contests: [],
  rankings: [],
  submissions: [],
  proposals: [],
  selectedProblemId: null,
  problemMode: "detail",
  profileHandle: null,
  search: "",
  toast: "",
  error: "",
  showAuth: false,
  busy: false
};

const tabs = [
  ["problems", "문제"],
  ["contests", "대회"],
  ["rankings", "랭킹"],
  ["status", "현황"],
  ["proposals", "문제 제안"],
  ["profile", "프로필"]
];

const app = document.querySelector("#app");
let pollTimer = null;

init();

async function init() {
  await refresh();
  render();
}

async function refresh() {
  const data = await api("/api/bootstrap");
  applyBootstrap(data);
}

function applyBootstrap(data) {
  state.me = data.me;
  state.ranks = data.ranks || [];
  state.languages = data.languages || [];
  if (!state.languages.some((language) => language.id === state.selectedLanguage)) {
    state.selectedLanguage = "c";
  }
  state.problems = data.problems || [];
  state.categories = data.categories || [];
  state.contests = data.contests || [];
  state.rankings = data.rankings || [];
  state.submissions = data.submissions || [];
  state.proposals = data.proposals || [];
  if (state.selectedProblemId && !state.problems.some((problem) => problem.id === state.selectedProblemId)) {
    state.selectedProblemId = null;
  }
  if (state.profileHandle && !state.rankings.some((user) => user.handle === state.profileHandle)) {
    state.profileHandle = null;
  }
  resetPolling();
}

function render() {
  app.innerHTML = `
    <div class="shell">
      ${renderTopbar()}
      <main class="main">
        ${state.error ? `<div class="notice error">${escapeHtml(state.error)}</div>` : ""}
        <div class="view" data-view="${state.tab}-${state.selectedProblemId || "list"}">
          ${renderCurrentTab()}
        </div>
      </main>
      ${state.showAuth ? renderAuthModal() : ""}
      ${state.toast ? `<div class="toast">${escapeHtml(state.toast)}</div>` : ""}
    </div>
  `;
  bindEvents();
}

function renderTopbar() {
  return `
    <header class="topbar">
      <div class="topbar-inner">
        <div class="brand">
          <div class="brand-logo">
            <img src="/assets/trex.png" alt="T-Rex" />
          </div>
          <div class="brand-text">
            <div class="brand-name">티라노</div>
            <div class="brand-sub">T-Rex Online Judge</div>
          </div>
        </div>
        <nav class="tabs" aria-label="메인 탭">
          ${tabs.map(([id, label]) => `
            <button class="tab ${state.tab === id ? "active" : ""}" data-tab="${id}">${label}</button>
          `).join("")}
        </nav>
        <div class="account">
          ${state.me ? `
            <span class="handle-pill">
              ${difficultyPill(state.me.tier)}
              ${escapeHtml(state.me.handle)}
            </span>
            <button class="btn secondary" data-action="logout">${icon("logOut")}로그아웃</button>
          ` : `
            <button class="btn secondary" data-auth="signup">${icon("userPlus")}회원가입</button>
            <button class="btn" data-auth="login">${icon("logIn")}로그인</button>
          `}
        </div>
      </div>
    </header>
  `;
}

function renderCurrentTab() {
  if (state.tab === "contests") return renderContests();
  if (state.tab === "rankings") return renderRankings();
  if (state.tab === "status") return renderStatus();
  if (state.tab === "proposals") return renderProposals();
  if (state.tab === "profile") return renderProfile();
  return renderProblems();
}

function renderProblems() {
  const problems = filteredProblems();
  const selected = state.problems.find((problem) => problem.id === state.selectedProblemId);

  if (selected) {
    return `
      <section class="panel detail-page">
        ${state.problemMode === "submit" ? renderProblemSubmit(selected) : renderProblemDetail(selected)}
      </section>
    `;
  }

  return `
    <section class="panel">
      <div class="panel-head">
        <h1 class="panel-title">문제</h1>
        <div class="toolbar">
          <div class="search">
            <input value="${escapeAttr(state.search)}" data-input="search" placeholder="번호, 제목 검색" />
          </div>
        </div>
      </div>
      ${problems.length ? `
        <div class="problem-list">
          ${problems.map((problem) => renderProblemRow(problem)).join("")}
        </div>
      ` : `<div class="empty">아직 등록된 문제가 없습니다.</div>`}
    </section>
  `;
}

function renderProblemRow(problem) {
  return `
    <button class="problem-row" data-problem-id="${problem.id}">
      <span class="problem-id">#${problem.id}</span>
      <span>
        <span class="problem-title">
          <span>${escapeHtml(problem.title)}</span>
        </span>
        <span class="meta">
          <span>${escapeHtml(problem.category)}</span>
          <span>정답 ${problem.solvedCount}</span>
          <span class="rate-chip">정답률 ${formatRate(problem.acceptanceRate)}</span>
        </span>
      </span>
      ${difficultyPill(problem.difficulty)}
    </button>
  `;
}

function renderProblemDetail(problem) {
  return `
    <div class="panel-head">
      <button class="btn secondary" data-action="back-problems">${icon("arrowLeft")}목록</button>
      <div class="detail-title">
        <div>
          <h2>${escapeHtml(problem.title)}</h2>
          <div class="meta">
            <span>#${problem.id}</span>
            <span>${problem.timeLimitMs / 1000}s</span>
            <span>${problem.memoryLimitMb}MB</span>
            <span class="rate-chip">정답률 ${formatRate(problem.acceptanceRate)}</span>
          </div>
        </div>
        ${difficultyPill(problem.difficulty)}
      </div>
      <div class="button-row">
        ${state.me?.role === "admin" ? `<button class="btn danger" data-action="delete-problem">${icon("trash")}삭제</button>` : ""}
        <button class="btn" data-action="open-submit">${icon("play")}제출</button>
      </div>
    </div>
    <div class="panel-body detail">
      <div class="statement">
        <p>${escapeHtml(problem.statement)}</p>
        <h3>입력</h3>
        <p>${escapeHtml(problem.input)}</p>
        <h3>출력</h3>
        <p>${escapeHtml(problem.output)}</p>
        <h3>예제 입출력</h3>
        ${renderSampleCases(problem.samples || [])}
      </div>
    </div>
  `;
}

function renderProblemSubmit(problem) {
  return `
    <div class="panel-head">
      <button class="btn secondary" data-action="back-detail">${icon("arrowLeft")}문제</button>
      <div class="detail-title">
        <div>
          <h2>${escapeHtml(problem.title)} 제출</h2>
          <div class="meta">
            <span>#${problem.id}</span>
            <span>${escapeHtml(languageLabel(state.selectedLanguage))}</span>
            <span class="rate-chip">정답률 ${formatRate(problem.acceptanceRate)}</span>
          </div>
        </div>
        ${difficultyPill(problem.difficulty)}
      </div>
    </div>
    <div class="panel-body detail">
      <form data-form="submit" class="section">
        <div class="field">
          <label for="language">언어</label>
          <select id="language" name="language" data-input="language">
            ${state.languages.map((language) => `
              <option value="${language.id}" ${language.id === state.selectedLanguage ? "selected" : ""}>${escapeHtml(language.label)}</option>
            `).join("")}
          </select>
        </div>
        <div class="field">
          <label for="source">${escapeHtml(languageLabel(state.selectedLanguage))}</label>
          <textarea id="source" class="codebox" name="source" spellcheck="false" placeholder="코드를 붙여넣으세요"></textarea>
        </div>
        <div class="button-row">
          <button class="btn" type="submit" ${state.me ? "" : "disabled"}>${icon("play")}제출</button>
        </div>
      </form>
    </div>
  `;
}

function renderContests() {
  return `
    <section class="panel">
      <div class="panel-head">
        <h1 class="panel-title">대회</h1>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>대회명</th>
              <th>상태</th>
              <th>기간</th>
              <th>문제</th>
              <th>참가</th>
            </tr>
          </thead>
          <tbody>
            ${state.contests.length ? state.contests.map((contest) => `
              <tr>
                <td><strong>${escapeHtml(contest.title)}</strong></td>
                <td><span class="badge wait">${escapeHtml(contest.status)}</span></td>
                <td>${formatDate(contest.startAt)} - ${formatDate(contest.endAt)}</td>
                <td>${contest.problemIds.length}</td>
                <td>${contest.participants}</td>
              </tr>
            `).join("") : `<tr><td colspan="5" class="empty">아직 등록된 대회가 없습니다.</td></tr>`}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderRankings() {
  return `
    <section class="panel">
      <div class="panel-head">
        <h1 class="panel-title">랭킹</h1>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>순위</th>
              <th>핸들</th>
              <th>티어</th>
              <th>해결</th>
              <th>점수</th>
            </tr>
          </thead>
          <tbody>
            ${state.rankings.map((user, index) => `
              <tr>
                <td class="mono">${index + 1}</td>
                <td>
                  <button class="profile-link" data-profile-handle="${escapeAttr(user.handle)}">
                    ${avatarMarkup(user, "mini")}
                    <strong>${escapeHtml(user.handle)}</strong>
                  </button>
                  ${user.role === "admin" ? ` <span class="badge">admin</span>` : ""}
                </td>
                <td>${difficultyPill(user.tier)}</td>
                <td>${user.solvedCount}</td>
                <td>${user.score}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderStatus() {
  return `
    <section class="panel">
      <div class="panel-head">
        <h1 class="panel-title">채점 현황</h1>
        <button class="btn secondary" data-action="refresh">${icon("refresh")}새로고침</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>번호</th>
              <th>사용자</th>
              <th>문제</th>
              <th>언어</th>
              <th>결과</th>
              <th>시간</th>
              <th>제출</th>
            </tr>
          </thead>
          <tbody>
            ${state.submissions.length ? state.submissions.map((submission) => `
              <tr>
                <td class="mono">#${submission.id}</td>
                <td>${escapeHtml(submission.handle)}</td>
                <td>${submission.problemId}. ${escapeHtml(submission.problemTitle)}</td>
                <td>${escapeHtml(submission.languageLabel || languageLabel(submission.language))}</td>
                <td>
                  <span class="badge ${resultClass(submission)}">${escapeHtml(submission.result || submission.status)}</span>
                  <div class="muted">${escapeHtml(submission.detail || "")}</div>
                </td>
                <td>${submission.runtimeMs ? `${submission.runtimeMs}ms` : "-"}</td>
                <td class="nowrap">${formatDate(submission.createdAt)}</td>
              </tr>
            `).join("") : `
              <tr><td colspan="7" class="empty">아직 제출이 없습니다.</td></tr>
            `}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderProposals() {
  const isAdmin = state.me?.handle === "cjh_cpp";
  const visibleProposals = isAdmin
    ? state.proposals.filter((proposal) => proposal.proposerHandle !== "cjh_cpp")
    : state.proposals;
  if (!state.me) {
    return `
      <section class="panel">
        <div class="panel-head">
          <h1 class="panel-title">문제 제안</h1>
        </div>
        <div class="empty">로그인 후 문제를 제안할 수 있습니다.</div>
      </section>
    `;
  }

  if (isAdmin) {
    return `
      <section class="section">
        <div class="panel">
          <div class="panel-head">
            <h1 class="panel-title">공식 문제 추가</h1>
          </div>
          <div class="panel-body">
            ${renderProposalForm("problem")}
          </div>
        </div>
        <div class="panel">
          <div class="panel-head">
            <h2 class="panel-title">유저 문제 제안</h2>
          </div>
          <div class="panel-body section">
            ${visibleProposals.length ? visibleProposals.map(renderProposalItem).join("") : `<div class="empty">승인할 제안이 없습니다.</div>`}
          </div>
        </div>
      </section>
    `;
  }

  return `
    <div class="split">
      <section class="panel">
        <div class="panel-head">
          <h1 class="panel-title">문제 제안</h1>
        </div>
        <div class="panel-body">
          ${renderProposalForm("proposal")}
        </div>
      </section>
      <section class="section">
        <div class="panel">
          <div class="panel-head">
            <h2 class="panel-title">내 제안</h2>
          </div>
          <div class="panel-body section">
            ${visibleProposals.length ? visibleProposals.map(renderProposalItem).join("") : `<div class="empty">표시할 제안이 없습니다.</div>`}
          </div>
        </div>
      </section>
    </div>
  `;
}

function renderProfile() {
  const handle = state.profileHandle || state.me?.handle;
  const user = state.rankings.find((entry) => entry.handle === handle) || state.me;
  if (!user) {
    return `
      <section class="panel">
        <div class="panel-head">
          <h1 class="panel-title">프로필</h1>
        </div>
        <div class="empty">로그인 후 프로필을 볼 수 있습니다.</div>
      </section>
    `;
  }

  const isOwnProfile = Boolean(state.me && user.handle === state.me.handle);
  const profileSubmissions = state.submissions.filter((submission) => submission.handle === user.handle);
  const accepted = profileSubmissions.filter((submission) => submission.result === "맞았습니다").length;
  const latest = profileSubmissions.slice(0, 6);

  return `
    <section class="profile-grid">
      <div class="panel profile-hero">
        ${avatarMarkup(user, "hero")}
        <div>
          <h1>${escapeHtml(user.handle)}</h1>
          <div class="meta">
            ${difficultyPill(user.tier)}
            ${user.role === "admin" ? `<span class="badge">admin</span>` : ""}
            ${isOwnProfile ? `<span class="badge ok">내 프로필</span>` : ""}
          </div>
          ${isOwnProfile ? `
            <div class="profile-actions">
              <label class="btn secondary file-button">
                ${icon("image")}사진 변경
                <input type="file" accept="image/png,image/jpeg,image/webp" data-input="avatar" />
              </label>
              ${user.avatarDataUrl ? `<button class="btn secondary" data-action="remove-avatar">${icon("x")}사진 삭제</button>` : ""}
            </div>
          ` : ""}
        </div>
      </div>
      <div class="profile-stats">
        ${renderStat("점수", user.score)}
        ${renderStat("해결", user.solvedCount)}
        ${renderStat("정답 제출", accepted)}
        ${renderStat("전체 제출", profileSubmissions.length)}
      </div>
      <div class="panel profile-main">
        <div class="panel-head">
          <h2 class="panel-title">최근 제출</h2>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>번호</th>
                <th>문제</th>
                <th>결과</th>
                <th>제출</th>
              </tr>
            </thead>
            <tbody>
              ${latest.length ? latest.map((submission) => `
                <tr>
                  <td class="mono">#${submission.id}</td>
                  <td>${submission.problemId}. ${escapeHtml(submission.problemTitle)}</td>
                  <td><span class="badge ${resultClass(submission)}">${escapeHtml(submission.result || submission.status)}</span></td>
                  <td class="nowrap">${formatDate(submission.createdAt)}</td>
                </tr>
              `).join("") : `<tr><td colspan="4" class="empty">아직 제출이 없습니다.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;
}

function renderStat(label, value) {
  return `
    <div class="panel stat-card">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value)}</strong>
    </div>
  `;
}

function avatarMarkup(user, size = "hero") {
  const cls = size === "mini" ? "profile-avatar mini" : "profile-avatar";
  if (user.avatarDataUrl) {
    return `<span class="${cls}"><img src="${escapeAttr(user.avatarDataUrl)}" alt="${escapeAttr(user.handle)} 프로필 사진" /></span>`;
  }
  return `<span class="${cls}">${escapeHtml(user.handle.slice(0, 2).toUpperCase())}</span>`;
}

function renderProposalForm(kind) {
  return `
    <form class="form-grid" data-form="${kind}">
      <div class="field full">
        <label>제목</label>
        <input name="title" required />
      </div>
      <div class="field">
        <label>난이도</label>
        <select name="rank">
          ${state.ranks.map((rank) => `<option value="${rank.rank}">${rank.rank}</option>`).join("")}
        </select>
      </div>
      <div class="field">
        <label>단계</label>
        <select name="level">
          <option value="5">V</option>
          <option value="4">IV</option>
          <option value="3">III</option>
          <option value="2">II</option>
          <option value="1">I</option>
        </select>
      </div>
      <div class="field">
        <label>시간 제한(ms)</label>
        <input name="timeLimitMs" type="number" value="2000" min="500" max="10000" />
      </div>
      <div class="field full">
        <label>문제 설명</label>
        <textarea name="statement" required></textarea>
      </div>
      <div class="field full">
        <label>입력 설명</label>
        <textarea name="input" required></textarea>
      </div>
      <div class="field full">
        <label>출력 설명</label>
        <textarea name="output" required></textarea>
      </div>
      ${renderCaseEditor("samples", "예제 입출력", "사용자에게 공개되는 예시입니다.")}
      ${renderCaseEditor("tests", "채점 테스트 케이스", "제출을 채점할 때 사용하는 케이스입니다.")}
      <div class="button-row full">
        <button class="btn" type="submit">${icon(kind === "problem" ? "plus" : "send")}${kind === "problem" ? "추가" : "제안"}</button>
      </div>
    </form>
  `;
}

function renderCaseEditor(type, title, help) {
  return `
    <div class="field full case-editor">
      <div class="case-editor-head">
        <label>${escapeHtml(title)}</label>
        <span class="muted">${escapeHtml(help)}</span>
      </div>
      <div class="case-list" data-case-list="${type}">
        ${renderCaseRow(type)}
      </div>
      <button class="btn secondary" type="button" data-add-case="${type}">${icon("plus")}${escapeHtml(title)} 추가</button>
    </div>
  `;
}

function renderCaseRow(type) {
  return `
    <div class="case-row" data-case-row="${type}">
      <div class="field">
        <label>입력</label>
        <textarea data-case-input="${type}" required></textarea>
      </div>
      <div class="field">
        <label>출력</label>
        <textarea data-case-output="${type}" required></textarea>
      </div>
      <button class="btn secondary case-remove" type="button" data-remove-case>${icon("x")}삭제</button>
    </div>
  `;
}

function renderProposalItem(proposal) {
  return `
    <div class="category-tile">
      <div class="detail-title">
        <div>
          <strong>${escapeHtml(proposal.title)}</strong>
          <div class="meta">
            <span>${escapeHtml(proposal.proposerHandle || "")}</span>
            <span>${escapeHtml(proposal.reviewerHandle || "cjh_cpp")}</span>
          </div>
        </div>
        ${difficultyPill(proposal.difficulty)}
      </div>
      <div class="button-row">
        <span class="badge ${proposal.status === "승인됨" ? "ok" : "wait"}">${escapeHtml(proposal.status)}</span>
        ${state.me?.role === "admin" && proposal.status !== "승인됨" ? `
          <button class="btn soft" data-approve="${proposal.id}">${icon("check")}승인</button>
        ` : ""}
      </div>
    </div>
  `;
}

function renderAuthModal() {
  const isSignup = state.authMode === "signup";
  return `
    <div class="modal-backdrop" data-close-auth>
      <div class="modal" role="dialog" aria-modal="true" aria-label="${isSignup ? "회원가입" : "로그인"}">
        <div class="panel-head">
          <h2 class="panel-title">${isSignup ? "회원가입" : "로그인"}</h2>
          <button class="btn secondary" data-close-auth>${icon("x")}닫기</button>
        </div>
        <div class="panel-body">
          <form class="section" data-form="auth">
            <div class="field">
              <label>핸들</label>
              <input name="handle" autocomplete="username" required />
            </div>
            ${isSignup ? `
              <div class="field">
                <label>이메일</label>
                <input name="email" type="email" autocomplete="email" required />
              </div>
            ` : ""}
            <div class="field">
              <label>비밀번호</label>
              <input name="password" type="password" autocomplete="${isSignup ? "new-password" : "current-password"}" required />
            </div>
            <div class="button-row">
              <button type="button" class="btn secondary" data-auth="${isSignup ? "login" : "signup"}">
                ${isSignup ? "로그인으로" : "회원가입으로"}
              </button>
              <button class="btn" type="submit">${icon(isSignup ? "userPlus" : "logIn")}${isSignup ? "가입" : "로그인"}</button>
            </div>
          </form>
        </div>
      </div>
    </div>
  `;
}

function bindEvents() {
  document.querySelectorAll("[data-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      state.tab = button.dataset.tab;
      state.profileHandle = null;
      if (state.tab !== "problems") state.selectedProblemId = null;
      state.error = "";
      render();
    });
  });

  document.querySelectorAll("[data-profile-handle]").forEach((button) => {
    button.addEventListener("click", () => {
      state.profileHandle = button.dataset.profileHandle;
      state.tab = "profile";
      state.selectedProblemId = null;
      state.error = "";
      render();
    });
  });

  document.querySelectorAll("[data-auth]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      state.authMode = button.dataset.auth;
      state.showAuth = true;
      state.error = "";
      render();
    });
  });

  document.querySelectorAll("[data-close-auth]").forEach((element) => {
    element.addEventListener("click", (event) => {
      if (event.target === element || element.matches("button")) {
        state.showAuth = false;
        render();
      }
    });
  });

  document.querySelectorAll("[data-problem-id]").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedProblemId = Number(button.dataset.problemId);
      state.problemMode = "detail";
      render();
    });
  });

  document.querySelector("[data-action='back-problems']")?.addEventListener("click", () => {
    state.selectedProblemId = null;
    state.problemMode = "detail";
    state.error = "";
    render();
  });

  document.querySelector("[data-action='open-submit']")?.addEventListener("click", () => {
    state.problemMode = "submit";
    state.error = "";
    render();
  });

  document.querySelector("[data-action='delete-problem']")?.addEventListener("click", deleteProblem);

  document.querySelector("[data-action='back-detail']")?.addEventListener("click", () => {
    state.problemMode = "detail";
    state.error = "";
    render();
  });

  document.querySelector("[data-input='search']")?.addEventListener("input", (event) => {
    state.search = event.target.value;
    const caret = event.target.selectionStart;
    render();
    requestAnimationFrame(() => {
      const input = document.querySelector("[data-input='search']");
      input?.focus();
      input?.setSelectionRange(caret, caret);
    });
  });

  document.querySelector("[data-input='language']")?.addEventListener("change", (event) => {
    state.selectedLanguage = event.target.value;
    setCookie("tirano_language", state.selectedLanguage, 365);
    render();
  });

  document.querySelector("[data-input='avatar']")?.addEventListener("change", async (event) => {
    await updateAvatarFromFile(event.target.files?.[0]);
  });

  document.querySelector("[data-action='remove-avatar']")?.addEventListener("click", async () => {
    await updateAvatar("");
  });

  document.querySelectorAll("[data-add-case]").forEach((button) => {
    button.addEventListener("click", () => {
      const list = button.closest("form")?.querySelector(`[data-case-list="${button.dataset.addCase}"]`);
      if (!list) return;
      list.insertAdjacentHTML("beforeend", renderCaseRow(button.dataset.addCase));
      bindCaseRemove(list.lastElementChild?.querySelector("[data-remove-case]"));
    });
  });

  document.querySelectorAll("[data-remove-case]").forEach((button) => {
    bindCaseRemove(button);
  });

  document.querySelector("[data-action='logout']")?.addEventListener("click", async () => {
    await api("/api/logout", { method: "POST" });
    state.me = null;
    state.toast = "로그아웃되었습니다.";
    await refresh();
    render();
    hideToastSoon();
  });

  document.querySelector("[data-action='refresh']")?.addEventListener("click", async () => {
    await refresh();
    state.toast = "새로고침했습니다.";
    render();
    hideToastSoon();
  });

  document.querySelector("[data-form='auth']")?.addEventListener("submit", submitAuth);
  document.querySelector("[data-form='submit']")?.addEventListener("submit", submitCode);
  document.querySelectorAll("[data-form='proposal'], [data-form='problem']").forEach((form) => {
    form.addEventListener("submit", submitProblemLike);
  });
  document.querySelectorAll("[data-approve]").forEach((button) => {
    button.addEventListener("click", () => approveProposal(Number(button.dataset.approve)));
  });
}

async function submitAuth(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const payload = Object.fromEntries(new FormData(form).entries());
  const endpoint = state.authMode === "signup" ? "/api/signup" : "/api/login";
  try {
    const data = await api(endpoint, { method: "POST", body: payload });
    applyBootstrap(data.bootstrap);
    state.me = data.user;
    state.showAuth = false;
    state.toast = state.authMode === "signup" ? "가입되었습니다." : "로그인되었습니다.";
    render();
    hideToastSoon();
  } catch (error) {
    state.error = error.message;
    render();
  }
}

async function updateAvatarFromFile(file) {
  if (!file) return;
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
    state.error = "PNG, JPG, WEBP 이미지만 사용할 수 있습니다.";
    render();
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    state.error = "프로필 사진은 5MB 이하 파일만 선택할 수 있습니다.";
    render();
    return;
  }
  try {
    const imageDataUrl = await resizeImage(file);
    await updateAvatar(imageDataUrl);
  } catch (error) {
    state.error = error.message;
    render();
  }
}

async function updateAvatar(imageDataUrl) {
  try {
    const data = await api("/api/profile-photo", {
      method: "POST",
      body: { imageDataUrl }
    });
    applyBootstrap(data.bootstrap);
    state.me = data.user;
    state.profileHandle = null;
    state.tab = "profile";
    state.toast = imageDataUrl ? "프로필 사진을 변경했습니다." : "프로필 사진을 삭제했습니다.";
    render();
    hideToastSoon();
  } catch (error) {
    state.error = error.message;
    render();
  }
}

function resizeImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("이미지를 읽을 수 없습니다."));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("이미지 파일을 확인해 주세요."));
      image.onload = () => {
        const maxSide = 320;
        const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
        const width = Math.max(1, Math.round(image.width * scale));
        const height = Math.max(1, Math.round(image.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.86));
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function submitCode(event) {
  event.preventDefault();
  const selected = state.problems.find((problem) => problem.id === state.selectedProblemId);
  if (!selected) return;
  const form = event.currentTarget;
  const formData = new FormData(form);
  const source = formData.get("source");
  const language = formData.get("language") || state.selectedLanguage;
  state.selectedLanguage = language;
  setCookie("tirano_language", language, 365);
  try {
    const data = await api("/api/submissions", {
      method: "POST",
      body: { problemId: selected.id, language, source }
    });
    applyBootstrap(data.bootstrap);
    state.tab = "status";
    state.toast = "제출이 채점 큐에 들어갔습니다.";
    render();
    hideToastSoon();
  } catch (error) {
    state.error = error.message;
    render();
  }
}

async function submitProblemLike(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const kind = form.dataset.form;
  const formData = Object.fromEntries(new FormData(form).entries());
  const payload = {
    title: formData.title,
    rank: formData.rank,
    level: Number(formData.level),
    timeLimitMs: Number(formData.timeLimitMs),
    memoryLimitMb: 128,
    statement: formData.statement,
    input: formData.input,
    output: formData.output,
    samples: collectCases(form, "samples"),
    tests: collectCases(form, "tests")
  };
  try {
    const endpoint = kind === "problem" ? "/api/problems" : "/api/proposals";
    const data = await api(endpoint, { method: "POST", body: payload });
    applyBootstrap(data.bootstrap);
    form.reset();
    state.toast = kind === "problem" ? "문제를 추가했습니다." : "문제를 제안했습니다.";
    render();
    hideToastSoon();
  } catch (error) {
    state.error = error.message;
    render();
  }
}

function bindCaseRemove(button) {
  button?.addEventListener("click", () => {
    const row = button.closest("[data-case-row]");
    const list = row?.parentElement;
    if (!row || !list) return;
    if (list.querySelectorAll("[data-case-row]").length <= 1) {
      row.querySelectorAll("textarea").forEach((textarea) => {
        textarea.value = "";
      });
      return;
    }
    row.remove();
  });
}

function collectCases(form, type) {
  return [...form.querySelectorAll(`[data-case-row="${type}"]`)]
    .map((row) => ({
      input: row.querySelector(`[data-case-input="${type}"]`)?.value || "",
      output: row.querySelector(`[data-case-output="${type}"]`)?.value || ""
    }))
    .filter((test) => test.input.length > 0 && test.output.length > 0);
}

async function approveProposal(id) {
  try {
    const data = await api(`/api/proposals/${id}/approve`, { method: "POST" });
    applyBootstrap(data.bootstrap);
    state.toast = "제안을 공식 문제로 승인했습니다.";
    render();
    hideToastSoon();
  } catch (error) {
    state.error = error.message;
    render();
  }
}

async function deleteProblem() {
  const selected = state.problems.find((problem) => problem.id === state.selectedProblemId);
  if (!selected) return;
  if (!window.confirm(`${selected.title} 문제를 삭제할까요?`)) return;
  try {
    const data = await api(`/api/problems/${selected.id}`, { method: "DELETE" });
    applyBootstrap(data.bootstrap);
    state.selectedProblemId = null;
    state.problemMode = "detail";
    state.tab = "problems";
    state.toast = "문제를 삭제했습니다.";
    render();
    hideToastSoon();
  } catch (error) {
    state.error = error.message;
    render();
  }
}

function filteredProblems() {
  const keyword = state.search.trim().toLowerCase();
  return state.problems.filter((problem) => {
    const keywordOk = !keyword
      || String(problem.id).includes(keyword)
      || problem.title.toLowerCase().includes(keyword)
      || problem.category.toLowerCase().includes(keyword);
    return keywordOk;
  });
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    method: options.method || "GET",
    headers: options.body ? { "Content-Type": "application/json" } : {},
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "요청에 실패했습니다.");
  }
  return data;
}

function resetPolling() {
  if (pollTimer) clearInterval(pollTimer);
  if (state.submissions.some((submission) => submission.status !== "채점 완료")) {
    pollTimer = setInterval(async () => {
      await refresh();
      render();
    }, 1800);
  }
}

function hideToastSoon() {
  setTimeout(() => {
    state.toast = "";
    render();
  }, 2200);
}

function resultClass(submission) {
  if (submission.result === "맞았습니다") return "ok";
  if (submission.status !== "채점 완료") return "wait";
  return "bad";
}

function rankLabel(difficulty) {
  return `${difficulty.rank} ${romanNumeral(difficulty.level)}`;
}

function difficultyPill(difficulty) {
  const filled = Number(difficulty.level || 5);
  return `
    <span class="difficulty ${difficulty.rank}">
      <span class="difficulty-bars" aria-hidden="true">
        ${Array.from({ length: 5 }, (_, index) => `<span class="${index < filled ? "filled" : ""}"></span>`).join("")}
      </span>
      <span>${escapeHtml(rankLabel(difficulty))}</span>
    </span>
  `;
}

function renderSampleCases(samples) {
  if (!samples.length) return `<div class="empty">등록된 예제가 없습니다.</div>`;
  return samples.map((sample, index) => `
    <div class="sample-case">
      <h4>예제 ${index + 1}</h4>
      <div class="sample-grid">
        <div>
          <strong>입력</strong>
          <pre class="sample">${escapeHtml(sample.input)}</pre>
        </div>
        <div>
          <strong>출력</strong>
          <pre class="sample">${escapeHtml(sample.output)}</pre>
        </div>
      </div>
    </div>
  `).join("");
}

function languageLabel(id) {
  return state.languages.find((language) => language.id === id)?.label || ({ c: "C", cpp: "C++", python: "Python" }[id] || id);
}

function formatRate(value) {
  return `${Number(value || 0).toFixed(1).replace(/\\.0$/, "")}%`;
}

function romanNumeral(value) {
  return { 1: "I", 2: "II", 3: "III", 4: "IV", 5: "V" }[Number(value)] || "V";
}

function setCookie(name, value, days) {
  const expires = new Date(Date.now() + days * 86400000).toUTCString();
  document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; expires=${expires}; path=/; SameSite=Lax`;
}

function getCookie(name) {
  const key = `${encodeURIComponent(name)}=`;
  const found = document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(key));
  return found ? decodeURIComponent(found.slice(key.length)) : "";
}

function formatDate(value) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("ko-KR", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttr(value) {
  return escapeHtml(value).replaceAll("`", "&#096;");
}

function icon(name) {
  const icons = {
    logIn: `<svg class="icon" viewBox="0 0 24 24"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="M10 17l5-5-5-5"/><path d="M15 12H3"/></svg>`,
    logOut: `<svg class="icon" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>`,
    userPlus: `<svg class="icon" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6"/><path d="M22 11h-6"/></svg>`,
    play: `<svg class="icon" viewBox="0 0 24 24"><path d="M5 3l14 9-14 9V3z"/></svg>`,
    list: `<svg class="icon" viewBox="0 0 24 24"><path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/></svg>`,
    refresh: `<svg class="icon" viewBox="0 0 24 24"><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M3 21v-5h5"/><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>`,
    send: `<svg class="icon" viewBox="0 0 24 24"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/></svg>`,
    plus: `<svg class="icon" viewBox="0 0 24 24"><path d="M12 5v14"/><path d="M5 12h14"/></svg>`,
    check: `<svg class="icon" viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5"/></svg>`,
    x: `<svg class="icon" viewBox="0 0 24 24"><path d="M18 6L6 18"/><path d="M6 6l12 12"/></svg>`,
    arrowLeft: `<svg class="icon" viewBox="0 0 24 24"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></svg>`,
    image: `<svg class="icon" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/></svg>`,
    trash: `<svg class="icon" viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 15H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>`
  };
  return icons[name] || "";
}
