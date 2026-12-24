// 연차 계산 (근로기준법 제60조, 주 40시간 근로자 기준). 브라우저와 Node가 같이 쓴다.
// 날짜는 모두 "YYYY-MM-DD" 문자열로 다룬다. 시간대 문제를 피하려고 UTC Date로만 계산한다.
//
// - 입사 후 1년 미만(주기 0): 1개월 개근할 때마다 1일, 최대 11일. 입사 1년이 되면 소멸한다.
// - 1년 이상(주기 k ≥ 1): 15일 + (k-1)/2 내림, 최대 25일. 주기 시작일(입사 기념일)에 한꺼번에 발생한다.
// - 개근·출근율 80%는 모두 충족한 것으로 본다. 남은 연차는 다음 주기로 넘어가지 않는다.

export const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
export const fmt = (d) => d.toISOString().slice(0, 10);
export const addDays = (s, n) => fmt(new Date(parse(s).getTime() + n * 864e5));
export function addMonths(s, n) {
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return fmt(t);
}
export const addYears = (s, n) => addMonths(s, 12 * n);
export const weekday = (s) => parse(s).getUTCDay(); // 0=일

// asOf가 속한 주기 번호(입사일 기준 몇 년을 채웠는지). 입사 전이면 -1
export function cycleIndex(hire, asOf) {
  if (asOf < hire) return -1;
  let k = 0;
  while (addYears(hire, k + 1) <= asOf) k++;
  return k;
}
export const cycleOf = (hire, k) => ({ k, start: addYears(hire, k), end: addDays(addYears(hire, k + 1), -1) });
export const entitlement = (k) => (k <= 0 ? 11 : Math.min(25, 15 + Math.floor((k - 1) / 2)));

// 주기 k에서 asOf까지 발생한 연차 수
export function accrued(hire, k, asOf) {
  if (k > 0) return asOf >= addYears(hire, k) ? entitlement(k) : 0;
  let n = 0;
  for (let m = 1; m <= 11; m++) if (addMonths(hire, m) <= asOf) n++;
  return n;
}
// 1년 미만 직원의 다음 발생일(없으면 null)
export function nextAccrual(hire, asOf) {
  for (let m = 1; m <= 11; m++) { const d = addMonths(hire, m); if (d > asOf) return d; }
  return null;
}

// 주기를 달 단위 칸으로 나눈다. 시작일이 1일이 아니면 첫 달과 마지막 달이 반쪽이라 13칸이 된다.
export function monthColumns(c) {
  const cols = [];
  let y = +c.start.slice(0, 4), m = +c.start.slice(5, 7);
  const endKey = c.end.slice(0, 7);
  for (;;) {
    const key = `${y}-${String(m).padStart(2, "0")}`;
    let label = `${m}월`;
    if (key === c.start.slice(0, 7) && c.start.slice(8) !== "01") label += `(${+c.start.slice(8)}일~)`;
    else if (key === endKey && c.start.slice(8) !== "01") label += `(~${+c.end.slice(8)}일)`;
    cols.push({ key, label });
    if (key === endKey) break;
    m++; if (m > 12) { m = 1; y++; }
  }
  return cols;
}

const live = (records, empId) => records.filter((r) => r.empId === empId && !r.deleted);

// 한 주기 요약. asOf 이후 날짜는 '예정'이지만 사용 개수에 포함한다(사용자 결정 2026-11-28)
export function cycleSummary(emp, records, k, asOf) {
  const c = cycleOf(emp.hireDate, k);
  const recs = live(records, emp.id).filter((r) => r.date >= c.start && r.date <= c.end).sort((a, b) => a.date.localeCompare(b.date));
  const used = recs.reduce((s, r) => s + (r.days ?? 1), 0);
  const planned = recs.filter((r) => r.date > asOf);
  const total = entitlement(k);
  const got = accrued(emp.hireDate, k, asOf);
  // 칸 키에 연도가 들어 있어 첫 달과 마지막 달(같은 월, 다른 해)이 섞이지 않는다
  const cols = monthColumns(c).map((col) => ({ ...col, count: recs.filter((r) => r.date.startsWith(col.key)).reduce((s, r) => s + (r.days ?? 1), 0) }));
  return {
    k, start: c.start, end: c.end, total, accrued: got, used, planned: planned.length,
    remaining: got - used, remainingAtEnd: total - used, records: recs, months: cols,
    firstYear: k === 0, next: k === 0 ? nextAccrual(emp.hireDate, asOf) : null,
  };
}

export function currentSummary(emp, records, asOf) {
  const k = cycleIndex(emp.hireDate, asOf);
  if (k < 0) return null;
  return cycleSummary(emp, records, k, asOf);
}

// 지난(리셋된) 주기 목록. 기록 시작일(trackFrom) 이전 주기는 자료가 없으므로 뺀다
export function pastCycles(emp, records, asOf) {
  const k = cycleIndex(emp.hireDate, asOf);
  const out = [];
  for (let i = k - 1; i >= 0; i--) {
    const c = cycleOf(emp.hireDate, i);
    if (emp.trackFrom && c.end < emp.trackFrom) break;
    const s = cycleSummary(emp, records, i, asOf);
    out.push({ ...s, unused: s.total - s.used, partial: emp.trackFrom && c.start < emp.trackFrom });
  }
  return out;
}

// 퇴사 정산: 퇴사일(마지막 근무일)까지 발생·사용한 연차. 미사용분은 연차수당 정산 대상이다.
// 1년 근로를 마치고 그다음 날(입사 기념일)에도 근무해야 그 해 연차가 발생한다(대법원 2021다227100) → cycleIndex(hire, 퇴사일)
export function settlement(emp, records, leaveDate) {
  const k = cycleIndex(emp.hireDate, leaveDate);
  if (k < 0) return null;
  const c = cycleOf(emp.hireDate, k);
  const all = live(records, emp.id).filter((r) => r.date >= c.start).sort((a, b) => a.date.localeCompare(b.date));
  const until = all.filter((r) => r.date <= leaveDate);
  const after = all.filter((r) => r.date > leaveDate);
  const got = accrued(emp.hireDate, k, leaveDate);
  const used = until.reduce((s, r) => s + (r.days ?? 1), 0);
  return { k, start: c.start, end: c.end, leaveDate, accrued: got, used, unused: got - used, records: until, after, firstYear: k === 0 };
}

export const yearsOfService =(hire, asOf) => cycleIndex(hire, asOf) + 1; // n년차
export const dot = (s) => s.replaceAll("-", ".");
export const md = (s) => `${+s.slice(5, 7)}/${+s.slice(8)}`;
export const mdKo = (s) => `${+s.slice(5, 7)}월 ${+s.slice(8)}일`;
export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);

// ---------- 팀 달력 ----------
export const OVERLAP_LIMIT = 4; // 같은 날 이 인원 이상이면 경고 (사용자 결정 2026-11-28)
const KIND_RANK = { "연차": 0, "생일휴무": 1, "기타휴무": 2, "토요휴무": 3 };
// 날짜별 휴무자. 연차는 기록(records, 사용자가 고친 것 반영), 나머지는 노션 휴무 목록. 한 사람은 하루에 한 번만 세고,
// 노션에 먼저 등록한 순서로 늘어놓는다(등록 시각이 없는 수동 입력은 맨 뒤)
export function teamDays(state, from, to) {
  const emps = new Map(state.employees.map((e) => [e.id, e]));
  const days = new Map();
  const put = (empId, date, kind, created) => {
    const e = emps.get(empId);
    if (!e || date < from || date > to || date < e.hireDate || (e.leaveDate ? date > e.leaveDate : e.active === false)) return;
    const day = days.get(date) || new Map();
    const cur = day.get(empId);
    if (!cur) day.set(empId, { empId, name: e.name, kind, created: created || null });
    else {
      if (KIND_RANK[kind] < KIND_RANK[cur.kind]) cur.kind = kind;
      if (created && (!cur.created || created < cur.created)) cur.created = created;
    }
    days.set(date, day);
  };
  for (const r of state.records) if (!r.deleted) put(r.empId, r.date, "연차", r.notionCreated);
  for (const o of state.offdays || []) if (o.kind !== "연차") put(o.empId, o.date, o.kind, o.created);
  const order = (a, b) => (a.created ?? Infinity) - (b.created ?? Infinity) || a.name.localeCompare(b.name, "ko");
  return new Map([...days].sort(([a], [b]) => a.localeCompare(b)).map(([d, m]) => [d, [...m.values()].sort(order)]));
}
export const overlaps = (state, from) => [...teamDays(state, from, "9999-12-31")].filter(([, l]) => l.length >= OVERLAP_LIMIT);

// ---------- 연차 사용 촉진 (근로기준법 제61조) ----------
// 날짜는 '사용 기간이 끝나기 N개월 전을 기준'으로 계산한다. anniv = 주기가 끝난 다음 날(입사 기념일)
// 1년 이상: 6개월 전부터 10일 안에 통보 → (회신 없으면) 2개월 전까지 사용일 지정
// 1년 미만: 3개월 전부터 10일 안에 통보 → 1개월 전까지 지정, 그 뒤 발생분은 1개월 전부터 5일 안에 통보 → 10일 전까지 지정
export function promotionPlan(emp, records, today) {
  const s = currentSummary(emp, records, today);
  if (!s) return null;
  const anniv = addDays(s.end, 1);
  const win = (months, len) => ({ from: addMonths(anniv, -months), to: addDays(addMonths(anniv, -months), len - 1) });
  const before = (months) => addDays(addMonths(anniv, -months), -1);
  const defs = s.firstYear
    ? [{ key: "a1", label: "1차 통보", sub: "먼저 생긴 연차의 사용 시기 요청", reply: 10, ...win(3, 10) },
       { key: "a2", label: "1차 사용일 지정", sub: "회신이 없을 때", after: "a1", to: before(1) },
       { key: "b1", label: "2차 통보", sub: "1차 통보 뒤에 생긴 연차", reply: 10, ...win(1, 5) },
       { key: "b2", label: "2차 사용일 지정", sub: "회신이 없을 때", after: "b1", to: addDays(anniv, -11) }]
    : [{ key: "n1", label: "촉진 통보", sub: "미사용 일수와 사용 시기 요청", reply: 10, ...win(6, 10) },
       { key: "n2", label: "사용일 지정", sub: "회신이 없을 때", after: "n1", to: before(2) }];
  const done = emp.promo?.[s.start] || {};
  const steps = defs.map((d) => {
    const x = { ...d, done: done[d.key] || null };
    const prior = d.after && defs.find((p) => p.key === d.after);
    if (x.done) x.state = "done";
    else if (s.remainingAtEnd <= 0 || (s.remaining <= 0 && !s.firstYear)) x.state = "none";
    else if (prior && !done[prior.key]) x.state = today > prior.to ? "blocked" : "wait";
    else if (prior) {
      x.from = addDays(done[prior.key], 11); // 통보를 받고 10일 동안 회신을 기다린 다음 날부터
      x.state = today < x.from ? "reply" : today <= x.to ? "now" : "missed";
    } else x.state = today < x.from ? "soon" : today <= x.to ? "now" : "missed";
    x.dday = x.state === "soon" ? daysBetween(today, x.from) : x.state === "now" ? daysBetween(today, x.to) : null;
    return x;
  });
  return { cycle: s.start, end: s.end, remaining: s.remaining, firstYear: s.firstYear, accrued: s.accrued, steps };
}
// 지금 해야 하거나 2주 안에 시작하는 통보
export const promotionDue = (plan) => (plan ? plan.steps.filter((x) => x.state === "now" || (x.state === "soon" && x.dday <= 14)) : []);
