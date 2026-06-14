import http from "node:http";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import fssync from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 5090);
const DATA_DIR = path.join(__dirname, "data");
const DB_PATH = path.join(DATA_DIR, "db.json");
const PUBLIC_DIR = path.join(__dirname, "public");

const sessions = new Map();
let db = null;

const RANKS = ["Bronze", "Silver", "Gold", "Platinum", "Diamond", "Ruby"];
const RANK_LABELS = {
  Bronze: "브론즈",
  Silver: "실버",
  Gold: "골드",
  Platinum: "플레",
  Diamond: "다이아",
  Ruby: "루비"
};

const LANGUAGES = {
  c: { label: "C", sourceFile: "main.c" },
  cpp: { label: "C++", sourceFile: "main.cpp" },
  python: { label: "Python", sourceFile: "main.py" }
};

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml; charset=utf-8",
  ".ico": "image/x-icon"
};

await init();

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
      return;
    }
    await serveStatic(req, res, url);
  } catch (error) {
    console.error(error);
    sendJson(res, 500, { error: "서버 오류가 발생했습니다." });
  }
});

server.listen(PORT, () => {
  console.log(`Tirano OJ listening on http://localhost:${PORT}`);
});

async function init() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  if (!fssync.existsSync(DB_PATH)) {
    db = createSeedDb();
    await saveDb();
    return;
  }
  db = JSON.parse(await fs.readFile(DB_PATH, "utf8"));
  ensureAdmin();
  normalizeDb();
  await saveDb();
}

function createSeedDb() {
  const seed = {
    nextIds: { user: 2, problem: 1000, submission: 1, proposal: 1, contest: 1 },
    users: [],
    problems: [],
    contests: [],
    submissions: [],
    proposals: []
  };
  seed.users.push(createUser("cjh_cpp", "admin@tirano.local", "changminbabo@1", "admin"));
  return seed;
}

function ensureAdmin() {
  const admin = db.users.find((user) => user.handle === "cjh_cpp");
  const freshAdmin = createUser("cjh_cpp", "admin@tirano.local", "changminbabo@1", "admin");
  if (!admin) {
    freshAdmin.id = nextId("user");
    db.users.push(freshAdmin);
    return;
  }
  admin.role = "admin";
  admin.email ||= "admin@tirano.local";
  admin.salt = freshAdmin.salt;
  admin.passwordHash = freshAdmin.passwordHash;
}

function normalizeDb() {
  db.nextIds ||= { user: 1, problem: 1000, submission: 1, proposal: 1, contest: 1 };
  db.users ||= [];
  db.problems ||= [];
  db.contests ||= [];
  db.submissions ||= [];
  db.proposals ||= [];
  removeLegacySeedData();
  for (const problem of db.problems) {
    problem.samples = normalizeCases(problem.samples?.length ? problem.samples : problem.tests?.slice(0, 1));
    problem.tests = normalizeCases(problem.tests);
    problem.score ||= scoreForDifficulty(problem.difficulty?.rank || "Bronze", problem.difficulty?.level || 5);
    problem.solvedCount ||= 0;
    problem.submittedCount ||= 0;
  }
  for (const proposal of db.proposals) {
    proposal.reviewerHandle ||= "cjh_cpp";
    proposal.samples = normalizeCases(proposal.samples?.length ? proposal.samples : proposal.tests?.slice(0, 1));
    proposal.tests = normalizeCases(proposal.tests);
  }
  for (const user of db.users) {
    user.solved ||= [];
    user.avatarDataUrl ||= "";
    recomputeUserProgress(user);
  }
  const maxProblemId = db.problems.reduce((max, problem) => Math.max(max, problem.id), 999);
  db.nextIds.problem = Math.max(db.nextIds.problem || 1000, maxProblemId + 1);
}

function removeLegacySeedData() {
  const legacyTitles = new Set(["두 수 더하기", "가장 큰 수", "문자열 뒤집기", "부분합 찾기", "좌표 압축"]);
  const legacyContestTitles = new Set(["티라노 베타 라운드", "기초 알고리즘 스프린트"]);
  const legacyIds = new Set(
    db.problems
      .filter((problem) => problem.createdBy === "system" && legacyTitles.has(problem.title))
      .map((problem) => problem.id)
  );
  if (legacyIds.size === 0 && !db.contests.some((contest) => legacyContestTitles.has(contest.title))) return;
  db.problems = db.problems.filter((problem) => !legacyIds.has(problem.id));
  db.contests = db.contests.filter((contest) => !legacyContestTitles.has(contest.title));
  db.submissions = db.submissions.filter((submission) => !legacyIds.has(submission.problemId));
}

function createUser(handle, email, password, role = "user") {
  const salt = crypto.randomBytes(16).toString("hex");
  return {
    id: 1,
    handle,
    email,
    salt,
    passwordHash: hashPassword(password, salt),
    role,
    score: 0,
    tier: tierForScore(0),
    solved: [],
    avatarDataUrl: "",
    createdAt: new Date().toISOString()
  };
}

async function handleApi(req, res, url) {
  const route = url.pathname.replace(/^\/api/, "") || "/";
  const method = req.method || "GET";

  if (method === "GET" && route === "/me") {
    return sendJson(res, 200, { user: publicUser(getUser(req)) });
  }
  if (method === "POST" && route === "/signup") {
    return signup(req, res);
  }
  if (method === "POST" && route === "/login") {
    return login(req, res);
  }
  if (method === "POST" && route === "/logout") {
    return logout(req, res);
  }
  if (method === "POST" && route === "/profile-photo") {
    return updateProfilePhoto(req, res);
  }
  if (method === "GET" && route === "/bootstrap") {
    return sendJson(res, 200, buildBootstrap(getUser(req)));
  }
  if (method === "POST" && route === "/submissions") {
    return submit(req, res);
  }
  if (method === "POST" && route === "/proposals") {
    return proposeProblem(req, res);
  }
  if (method === "POST" && /^\/proposals\/\d+\/approve$/.test(route)) {
    const id = Number(route.split("/")[2]);
    return approveProposal(req, res, id);
  }
  if (method === "POST" && route === "/problems") {
    return createProblemFromRequest(req, res);
  }
  if (method === "DELETE" && /^\/problems\/\d+$/.test(route)) {
    const id = Number(route.split("/")[2]);
    return deleteProblem(req, res, id);
  }

  sendJson(res, 404, { error: "찾을 수 없는 API입니다." });
}

async function signup(req, res) {
  const body = await readBody(req);
  const handle = String(body.handle || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(handle)) {
    return sendJson(res, 400, { error: "핸들은 영문, 숫자, 밑줄 3~20자로 입력하세요." });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return sendJson(res, 400, { error: "이메일 형식을 확인하세요." });
  }
  if (password.length < 6) {
    return sendJson(res, 400, { error: "비밀번호는 6자 이상이어야 합니다." });
  }
  if (db.users.some((user) => user.handle.toLowerCase() === handle.toLowerCase())) {
    return sendJson(res, 409, { error: "이미 사용 중인 핸들입니다." });
  }
  if (db.users.some((user) => user.email.toLowerCase() === email)) {
    return sendJson(res, 409, { error: "이미 가입된 이메일입니다." });
  }
  const user = createUser(handle, email, password);
  user.id = nextId("user");
  db.users.push(user);
  await saveDb();
  issueSession(res, user);
  sendJson(res, 201, { user: publicUser(user), bootstrap: buildBootstrap(user) });
}

async function login(req, res) {
  const body = await readBody(req);
  const handle = String(body.handle || "").trim();
  const password = String(body.password || "");
  const user = db.users.find((entry) => entry.handle.toLowerCase() === handle.toLowerCase());
  if (!user || user.passwordHash !== hashPassword(password, user.salt)) {
    return sendJson(res, 401, { error: "핸들 또는 비밀번호가 올바르지 않습니다." });
  }
  issueSession(res, user);
  sendJson(res, 200, { user: publicUser(user), bootstrap: buildBootstrap(user) });
}

async function logout(req, res) {
  const token = parseCookies(req).tirano_session;
  if (token) sessions.delete(token);
  res.setHeader("Set-Cookie", "tirano_session=; Path=/; Max-Age=0; SameSite=Lax");
  sendJson(res, 200, { ok: true });
}

async function updateProfilePhoto(req, res) {
  const user = requireUser(req, res);
  if (!user) return;
  const body = await readBody(req, 900000);
  const imageDataUrl = String(body.imageDataUrl || "");
  if (!imageDataUrl) {
    user.avatarDataUrl = "";
    await saveDb();
    return sendJson(res, 200, { user: publicUser(user), bootstrap: buildBootstrap(user) });
  }
  if (!/^data:image\/(png|jpeg|jpg|webp);base64,[a-zA-Z0-9+/=]+$/.test(imageDataUrl)) {
    return sendJson(res, 400, { error: "PNG, JPG, WEBP 이미지만 사용할 수 있습니다." });
  }
  if (imageDataUrl.length > 700000) {
    return sendJson(res, 400, { error: "프로필 사진은 700KB 이하로 줄여 주세요." });
  }
  user.avatarDataUrl = imageDataUrl.replace("image/jpg", "image/jpeg");
  await saveDb();
  sendJson(res, 200, { user: publicUser(user), bootstrap: buildBootstrap(user) });
}

async function submit(req, res) {
  const user = requireUser(req, res);
  if (!user) return;
  const body = await readBody(req, 120000);
  const problemId = Number(body.problemId);
  const source = String(body.source || "");
  const language = String(body.language || "c");
  const problem = db.problems.find((entry) => entry.id === problemId);
  if (!problem) return sendJson(res, 404, { error: "문제를 찾을 수 없습니다." });
  if (!LANGUAGES[language]) return sendJson(res, 400, { error: "지원하지 않는 언어입니다." });
  if (source.trim().length < 5) return sendJson(res, 400, { error: "제출 코드가 너무 짧습니다." });

  const submission = {
    id: nextId("submission"),
    problemId,
    problemTitle: problem.title,
    userId: user.id,
    handle: user.handle,
    language,
    source,
    status: "채점 대기",
    result: null,
    detail: "",
    runtimeMs: null,
    createdAt: new Date().toISOString(),
    judgedAt: null
  };
  problem.submittedCount += 1;
  db.submissions.unshift(submission);
  await saveDb();
  setTimeout(() => judgeSubmission(submission.id).catch(console.error), 10);
  sendJson(res, 202, { submission: publicSubmission(submission), bootstrap: buildBootstrap(user) });
}

async function proposeProblem(req, res) {
  const user = requireUser(req, res);
  if (!user) return;
  if (user.handle === "cjh_cpp") {
    return sendJson(res, 403, { error: "관리자는 공식 문제 추가를 사용하세요." });
  }
  const body = await readBody(req, 160000);
  const parsed = parseProblemPayload(body, { allowEmptyTests: false });
  if (parsed.error) return sendJson(res, 400, { error: parsed.error });

  const proposal = {
    id: nextId("proposal"),
    ...parsed.problem,
    proposerId: user.id,
    proposerHandle: user.handle,
    reviewerHandle: "cjh_cpp",
    status: "검토 대기",
    createdAt: new Date().toISOString()
  };
  db.proposals.unshift(proposal);
  await saveDb();
  sendJson(res, 201, { proposal, bootstrap: buildBootstrap(user) });
}

async function approveProposal(req, res, id) {
  const user = requireAdmin(req, res);
  if (!user) return;
  const proposal = db.proposals.find((entry) => entry.id === id);
  if (!proposal) return sendJson(res, 404, { error: "제안 문제를 찾을 수 없습니다." });
  if (proposal.status === "승인됨") return sendJson(res, 409, { error: "이미 승인된 제안입니다." });
  const problem = {
    id: nextId("problem"),
    title: proposal.title,
    category: proposal.category,
    difficulty: proposal.difficulty,
    score: scoreForDifficulty(proposal.difficulty.rank, proposal.difficulty.level),
    timeLimitMs: proposal.timeLimitMs,
    memoryLimitMb: proposal.memoryLimitMb,
    statement: proposal.statement,
    input: proposal.input,
    output: proposal.output,
    samples: proposal.samples,
    tests: proposal.tests,
    solvedCount: 0,
    submittedCount: 0,
    createdBy: proposal.proposerHandle,
    createdAt: new Date().toISOString()
  };
  proposal.status = "승인됨";
  proposal.approvedBy = user.handle;
  proposal.approvedAt = new Date().toISOString();
  db.problems.push(problem);
  await saveDb();
  sendJson(res, 201, { problem, bootstrap: buildBootstrap(user) });
}

async function createProblemFromRequest(req, res) {
  const user = requireAdmin(req, res);
  if (!user) return;
  const body = await readBody(req, 160000);
  const parsed = parseProblemPayload(body, { allowEmptyTests: false });
  if (parsed.error) return sendJson(res, 400, { error: parsed.error });
  const problem = {
    id: nextId("problem"),
    ...parsed.problem,
    score: scoreForDifficulty(parsed.problem.difficulty.rank, parsed.problem.difficulty.level),
    solvedCount: 0,
    submittedCount: 0,
    createdBy: user.handle,
    createdAt: new Date().toISOString()
  };
  db.problems.push(problem);
  await saveDb();
  sendJson(res, 201, { problem, bootstrap: buildBootstrap(user) });
}

async function deleteProblem(req, res, id) {
  const user = requireAdmin(req, res);
  if (!user) return;
  const index = db.problems.findIndex((problem) => problem.id === id);
  if (index === -1) return sendJson(res, 404, { error: "문제를 찾을 수 없습니다." });

  db.problems.splice(index, 1);
  db.submissions = db.submissions.filter((submission) => submission.problemId !== id);
  for (const contest of db.contests) {
    contest.problemIds = (contest.problemIds || []).filter((problemId) => problemId !== id);
  }
  for (const account of db.users) {
    recomputeUserProgress(account);
  }

  await saveDb();
  sendJson(res, 200, { ok: true, deletedProblemId: id, bootstrap: buildBootstrap(user) });
}

function parseProblemPayload(body) {
  const title = String(body.title || "").trim();
  const category = String(body.category || "일반").trim();
  const rank = String(body.rank || body.difficulty?.rank || "").trim();
  const level = Number(body.level || body.difficulty?.level || 0);
  const statement = String(body.statement || "").trim();
  const input = String(body.input || "").trim();
  const output = String(body.output || "").trim();
  const timeLimitMs = clamp(Number(body.timeLimitMs || 2000), 500, 10000);
  const memoryLimitMb = clamp(Number(body.memoryLimitMb || 128), 32, 1024);
  const samples = parseCases(body.samples);
  const tests = parseCases(body.tests);
  if (title.length < 2) return { error: "문제 제목을 입력하세요." };
  if (!RANKS.includes(rank)) return { error: "난이도를 선택하세요." };
  if (!Number.isInteger(level) || level < 1 || level > 5) return { error: "단계는 1~5만 가능합니다." };
  if (statement.length < 8) return { error: "문제 설명을 조금 더 자세히 입력하세요." };
  if (!input || !output) return { error: "입력/출력 설명을 입력하세요." };
  if (samples.length === 0) return { error: "예제 입출력을 최소 1개 입력하세요." };
  if (tests.length === 0) return { error: "테스트 케이스를 최소 1개 입력하세요." };
  return {
    problem: {
      title,
      category,
      difficulty: { rank, level },
      timeLimitMs,
      memoryLimitMb,
      statement,
      input,
      output,
      samples,
      tests
    }
  };
}

function parseCases(value) {
  return normalizeCases(value).slice(0, 30);
}

function normalizeCases(value) {
  const source = Array.isArray(value) ? value : [];
  return source
    .map((test) => ({
      input: String(test.input ?? ""),
      output: String(test.output ?? "")
    }))
    .filter((test) => test.input.length > 0 && test.output.length > 0)
    .slice(0, 20);
}

async function judgeSubmission(submissionId) {
  const submission = db.submissions.find((entry) => entry.id === submissionId);
  if (!submission) return;
  const problem = db.problems.find((entry) => entry.id === submission.problemId);
  const user = db.users.find((entry) => entry.id === submission.userId);
  if (!problem || !user) return;

  submission.status = "채점 중";
  submission.detail = "컴파일 중";
  await saveDb();

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "tirano-"));
  const language = LANGUAGES[submission.language] ? submission.language : "c";
  const sourcePath = path.join(tmpDir, LANGUAGES[language].sourceFile);
  const exePath = path.join(tmpDir, "main");
  const started = Date.now();

  try {
    await fs.writeFile(sourcePath, submission.source, "utf8");
    const compile = await compileSubmission(language, tmpDir, sourcePath, exePath);
    if (compile && compile.code !== 0) {
      await finishSubmission(submission, "컴파일 에러", truncate(compile.stderr || compile.stdout || "컴파일에 실패했습니다."), started);
      return;
    }

    const judgeCases = [...(problem.samples || []), ...(problem.tests || [])];
    for (let i = 0; i < judgeCases.length; i += 1) {
      submission.detail = `${i + 1}/${judgeCases.length} 테스트 실행 중`;
      await saveDb();
      const test = judgeCases[i];
      const run = await runSubmission(language, tmpDir, sourcePath, exePath, test.input, problem.timeLimitMs);
      if (run.timedOut) {
        await finishSubmission(submission, "시간 초과", `${i + 1}번 테스트에서 시간 제한을 초과했습니다.`, started);
        return;
      }
      if (run.code !== 0) {
        await finishSubmission(submission, "런타임 에러", truncate(run.stderr || "프로그램이 비정상 종료되었습니다."), started);
        return;
      }
      if (normalizeOutput(run.stdout) !== normalizeOutput(test.output)) {
        await finishSubmission(submission, "오답", `${i + 1}번 테스트에서 정답과 출력이 다릅니다.`, started);
        return;
      }
    }

    await finishSubmission(submission, "맞았습니다", "모든 테스트를 통과했습니다.", started);
    if (!user.solved.includes(problem.id)) {
      user.solved.push(problem.id);
      user.score += problem.score;
      user.tier = tierForScore(user.score);
      problem.solvedCount += 1;
    }
    await saveDb();
  } catch (error) {
    await finishSubmission(submission, "채점 환경 오류", error.message || "채점 중 오류가 발생했습니다.", started);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function compileSubmission(language, tmpDir, sourcePath, exePath) {
  if (language === "python") return null;
  if (language === "cpp") {
    await createBitsHeader(tmpDir);
    return runProcess("g++", ["-std=c++17", "-O2", "-pipe", "-I", tmpDir, sourcePath, "-o", exePath], "", 8000, { cwd: tmpDir });
  }
  return runProcess("cc", ["-std=c17", "-O2", "-pipe", sourcePath, "-o", exePath], "", 8000, { cwd: tmpDir });
}

function runSubmission(language, tmpDir, sourcePath, exePath, input, timeoutMs) {
  if (language === "python") {
    return runProcess("python3", [sourcePath], input, timeoutMs, { cwd: tmpDir });
  }
  return runProcess(exePath, [], input, timeoutMs, { cwd: tmpDir });
}

async function createBitsHeader(tmpDir) {
  const bitsDir = path.join(tmpDir, "bits");
  await fs.mkdir(bitsDir, { recursive: true });
  await fs.writeFile(path.join(bitsDir, "stdc++.h"), [
    "#pragma once",
    "#include <algorithm>",
    "#include <array>",
    "#include <bitset>",
    "#include <cassert>",
    "#include <cctype>",
    "#include <cerrno>",
    "#include <cfloat>",
    "#include <chrono>",
    "#include <climits>",
    "#include <cmath>",
    "#include <complex>",
    "#include <cstdio>",
    "#include <cstdlib>",
    "#include <cstring>",
    "#include <deque>",
    "#include <exception>",
    "#include <fstream>",
    "#include <functional>",
    "#include <iomanip>",
    "#include <ios>",
    "#include <iostream>",
    "#include <iterator>",
    "#include <limits>",
    "#include <list>",
    "#include <map>",
    "#include <memory>",
    "#include <numeric>",
    "#include <queue>",
    "#include <random>",
    "#include <regex>",
    "#include <set>",
    "#include <sstream>",
    "#include <stack>",
    "#include <stdexcept>",
    "#include <string>",
    "#include <tuple>",
    "#include <type_traits>",
    "#include <unordered_map>",
    "#include <unordered_set>",
    "#include <utility>",
    "#include <vector>",
    ""
  ].join("\n"), "utf8");
}

function finishSubmission(submission, result, detail, started = null) {
  submission.status = "채점 완료";
  submission.result = result;
  submission.detail = detail;
  submission.runtimeMs = started ? Date.now() - started : null;
  submission.judgedAt = new Date().toISOString();
  return saveDb();
}

function runProcess(command, args, input, timeoutMs, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"], cwd: options.cwd });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      child.kill("SIGKILL");
      resolve({ code: null, stdout, stderr, timedOut: true });
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
      if (stdout.length > 1024 * 1024) child.kill("SIGKILL");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 1024 * 1024) child.kill("SIGKILL");
    });
    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code: 1, stdout, stderr: error.message, timedOut: false });
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut: false });
    });
    child.stdin.end(input);
  });
}

function buildBootstrap(user) {
  return {
    me: publicUser(user),
    ranks: RANKS.map((rank) => ({ rank, label: RANK_LABELS[rank] })),
    languages: Object.entries(LANGUAGES).map(([id, language]) => ({ id, label: language.label })),
    problems: db.problems
      .map(publicProblem)
      .sort((a, b) => a.id - b.id),
    categories: buildCategories(),
    contests: db.contests,
    rankings: db.users
      .map(publicUser)
      .sort((a, b) => b.score - a.score || b.solvedCount - a.solvedCount || a.handle.localeCompare(b.handle)),
    submissions: db.submissions.slice(0, 100).map(publicSubmission),
    proposals: user?.handle === "cjh_cpp"
      ? db.proposals.map(publicProposal)
      : db.proposals.filter((proposal) => proposal.proposerId === user?.id).map(publicProposal)
  };
}

function buildCategories() {
  const counts = new Map();
  for (const problem of db.problems) {
    counts.set(problem.category, (counts.get(problem.category) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    handle: user.handle,
    email: user.email,
    role: user.role,
    score: user.score,
    tier: tierForScore(user.score),
    solvedCount: user.solved?.length || 0,
    avatarDataUrl: user.avatarDataUrl || "",
    createdAt: user.createdAt
  };
}

function publicProblem(problem) {
  const acceptedSubmissions = db.submissions.filter((submission) => (
    submission.problemId === problem.id && submission.result === "맞았습니다"
  )).length;
  const acceptanceRate = problem.submittedCount > 0
    ? Math.round((acceptedSubmissions / problem.submittedCount) * 1000) / 10
    : 0;
  return {
    id: problem.id,
    title: problem.title,
    category: problem.category,
    difficulty: problem.difficulty,
    difficultyLabel: difficultyLabel(problem.difficulty),
    score: problem.score,
    timeLimitMs: problem.timeLimitMs,
    memoryLimitMb: problem.memoryLimitMb,
    statement: problem.statement,
    input: problem.input,
    output: problem.output,
    samples: problem.samples || [],
    sampleInput: problem.samples?.[0]?.input || "",
    sampleOutput: problem.samples?.[0]?.output || "",
    solvedCount: problem.solvedCount,
    submittedCount: problem.submittedCount,
    acceptedSubmissions,
    acceptanceRate
  };
}

function publicSubmission(submission) {
  return {
    id: submission.id,
    problemId: submission.problemId,
    problemTitle: submission.problemTitle,
    handle: submission.handle,
    language: submission.language,
    languageLabel: LANGUAGES[submission.language]?.label || submission.language,
    status: submission.status,
    result: submission.result,
    detail: submission.detail,
    runtimeMs: submission.runtimeMs,
    createdAt: submission.createdAt,
    judgedAt: submission.judgedAt
  };
}

function publicProposal(proposal) {
  return {
    id: proposal.id,
    title: proposal.title,
    category: proposal.category,
    difficulty: proposal.difficulty,
    proposerHandle: proposal.proposerHandle,
    reviewerHandle: proposal.reviewerHandle || "cjh_cpp",
    status: proposal.status,
    createdAt: proposal.createdAt
  };
}

function recomputeUserProgress(user) {
  const problemScores = new Map(db.problems.map((problem) => [problem.id, problem.score || 0]));
  user.solved = (user.solved || []).filter((id) => problemScores.has(id));
  user.score = user.solved.reduce((sum, id) => sum + (problemScores.get(id) || 0), 0);
  user.tier = tierForScore(user.score);
}

async function serveStatic(req, res, url) {
  const requested = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
  const filePath = path.normalize(path.join(PUBLIC_DIR, requested));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  try {
    const stat = await fs.stat(filePath);
    if (stat.isDirectory()) return serveIndex(res);
    const ext = path.extname(filePath);
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": "no-cache"
    });
    fssync.createReadStream(filePath).pipe(res);
  } catch {
    await serveIndex(res);
  }
}

async function serveIndex(res) {
  const html = await fs.readFile(path.join(PUBLIC_DIR, "index.html"), "utf8");
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
  res.end(html);
}

function sendJson(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

async function readBody(req, limit = 80000) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw new Error("요청 본문이 너무 큽니다.");
  }
  return body ? JSON.parse(body) : {};
}

function issueSession(res, user) {
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, user.id);
  res.setHeader("Set-Cookie", `tirano_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}`);
}

function getUser(req) {
  const token = parseCookies(req).tirano_session;
  if (!token) return null;
  const userId = sessions.get(token);
  if (!userId) return null;
  return db.users.find((user) => user.id === userId) || null;
}

function requireUser(req, res) {
  const user = getUser(req);
  if (!user) {
    sendJson(res, 401, { error: "로그인이 필요합니다." });
    return null;
  }
  return user;
}

function requireAdmin(req, res) {
  const user = requireUser(req, res);
  if (!user) return null;
  if (user.role !== "admin") {
    sendJson(res, 403, { error: "관리자 권한이 필요합니다." });
    return null;
  }
  return user;
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  return Object.fromEntries(
    header
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const index = part.indexOf("=");
        return [decodeURIComponent(part.slice(0, index)), decodeURIComponent(part.slice(index + 1))];
      })
  );
}

function hashPassword(password, salt) {
  return crypto.pbkdf2Sync(password, salt, 120000, 32, "sha256").toString("hex");
}

async function saveDb() {
  await fs.writeFile(DB_PATH, JSON.stringify(db, null, 2), "utf8");
}

function nextId(key) {
  const value = db.nextIds[key] || 1;
  db.nextIds[key] = value + 1;
  return value;
}

function scoreForDifficulty(rank, level) {
  const base = { Bronze: 20, Silver: 80, Gold: 220, Platinum: 500, Diamond: 1000, Ruby: 1800 }[rank] || 20;
  const step = { Bronze: 10, Silver: 20, Gold: 40, Platinum: 65, Diamond: 100, Ruby: 140 }[rank] || 10;
  return base + (5 - level) * step;
}

function tierForScore(score) {
  const thresholds = [
    ["Bronze", 5, 0], ["Bronze", 4, 60], ["Bronze", 3, 120], ["Bronze", 2, 200], ["Bronze", 1, 320],
    ["Silver", 5, 480], ["Silver", 4, 680], ["Silver", 3, 920], ["Silver", 2, 1200], ["Silver", 1, 1520],
    ["Gold", 5, 1900], ["Gold", 4, 2350], ["Gold", 3, 2850], ["Gold", 2, 3400], ["Gold", 1, 4000],
    ["Platinum", 5, 4700], ["Platinum", 4, 5500], ["Platinum", 3, 6400], ["Platinum", 2, 7400], ["Platinum", 1, 8500],
    ["Diamond", 5, 9800], ["Diamond", 4, 11200], ["Diamond", 3, 12700], ["Diamond", 2, 14300], ["Diamond", 1, 16000],
    ["Ruby", 5, 18000], ["Ruby", 4, 20500], ["Ruby", 3, 23500], ["Ruby", 2, 27000], ["Ruby", 1, 31000]
  ];
  let current = thresholds[0];
  for (const threshold of thresholds) {
    if (score >= threshold[2]) current = threshold;
  }
  return { rank: current[0], level: current[1], label: `${RANK_LABELS[current[0]]} ${current[1]}` };
}

function difficultyLabel(difficulty) {
  return `${RANK_LABELS[difficulty.rank] || difficulty.rank} ${difficulty.level}`;
}

function normalizeOutput(value) {
  return String(value)
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .trim();
}

function truncate(value, max = 1200) {
  const text = String(value || "");
  return text.length > max ? `${text.slice(0, max)}...` : text;
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}
