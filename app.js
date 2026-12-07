// 직원 개인 페이지(보기 전용). '#' 뒤의 열쇠로 본인 파일만 받아 풀어서 보여 준다. 규칙은 lib/share.mjs와 같다.
import * as C from "./calc.js";

const app = document.getElementById("app");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const message = (title, text) => { app.innerHTML = `<div class="card msg"><b>${title}</b><p>${text}</p></div>`; };
const sha = async (s) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const WD = "일월화수목금토";

async function load() {
  const key = location.hash.slice(1);
  if (!/^[A-Za-z0-9_-]{32}$/.test(key)) return message("개인 링크로 접속해 주세요", "담당자에게 받은 링크 전체를 그대로 열어야 합니다.");
  const id = [...(await sha("id:" + key))].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
  let buf;
  try {
    const r = await fetch(`d/${id}.bin?t=${Date.now()}`, { cache: "no-store" }); // 호스팅의 임시 저장본을 피한다
    if (r.status === 404) return message("사용할 수 없는 링크입니다", "링크가 바뀌었거나 공유가 중단됐습니다. 담당자에게 새 링크를 요청하세요.");
    if (!r.ok) throw new Error(r.status);
    buf = new Uint8Array(await r.arrayBuffer());
  } catch { return message("불러오지 못했습니다", "인터넷 연결을 확인하고 새로고침해 주세요."); }
  let data;
  try {
    const k = await crypto.subtle.importKey("raw", await sha("enc:" + key), "AES-GCM", false, ["decrypt"]);
    data = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.slice(0, 12) }, k, buf.slice(12))));
  } catch { return message("사용할 수 없는 링크입니다", "링크가 잘렸거나 바뀌었습니다. 담당자에게 새 링크를 요청하세요."); }
  render(data);
}

function render({ emp, coupons, records, at }) {
  const today = localToday();
  const updated = new Date(at).toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });
  document.title = `${emp.name} 연차`;
  const top = `<div class="top"><h1>${esc(emp.name)}님의 연차</h1><div class="muted">${updated} 업데이트</div></div>`;
  const s = C.currentSummary(emp, records, today);
  if (!s) { app.innerHTML = top + `<div class="card msg"><b>입사 전입니다</b><p>입사일 ${C.dot(emp.hireDate)}</p></div>`; return; }
  const left = C.daysBetween(today, C.addDays(s.end, 1));
  const base = Math.max(s.accrued, s.used, 1);
  const cls = s.remaining < 0 ? "neg" : s.remaining === 0 ? "zero" : "";
  const hint = s.firstYear ? `<div class="hint">입사 1년 미만은 한 달 개근마다 1일이 생깁니다. 이번 주기 최대 ${s.total}일${s.next ? ` · 다음 발생 ${C.dot(s.next)}` : ""}</div>` : "";
  const warn = s.remaining < 0 ? `<div class="hint warn">발생한 연차보다 ${-s.remaining}일 더 잡혀 있습니다.</div>` : "";
  const rows = s.records.map((r) => `<li><span>${r.date.slice(0, 4)}년 ${C.mdKo(r.date)} (${WD[C.weekday(r.date)]})</span><span class="tag${r.date > today ? " plan" : ""}">${r.date > today ? "예정" : "사용"}</span></li>`).join("");
  const year = today.slice(0, 4);
  const given = coupons?.[year];
  const bm = String(emp.birthday || "").match(/^\D*(\d{1,2})\D+(\d{1,2})/);
  const gd = given ? new Date(given) : null;
  app.innerHTML = `${top}
    <section class="card">
      <div class="hero ${cls}"><span>남은 연차</span><strong>${s.remaining}<em>일</em></strong></div>
      <div class="gauge${s.remaining < 0 ? " neg" : ""}"><i style="width:${((s.used - s.planned) / base) * 100}%"></i><i class="plan" style="width:${(s.planned / base) * 100}%"></i></div>
      <div class="stats"><div><span>발생${s.firstYear ? " (지금까지)" : ""}</span><b>${s.accrued}</b></div><div><span>사용</span><b>${s.used}</b></div><div class="p"><span>그중 예정</span><b>${s.planned}</b></div></div>
      ${hint}${warn}
    </section>
    <section class="card">
      <h2>이번 주기 <span class="dday${left <= 60 ? " soon" : ""}">리셋 D-${left}</span></h2>
      <div class="muted">${C.dot(s.start)} ~ ${C.dot(s.end)} · 남은 연차는 다음 주기로 넘어가지 않습니다.</div>
      <div class="months">${s.months.map((m) => `<div class="${m.count ? "has" : "empty"}${m.key === today.slice(0, 7) ? " now" : ""}"><i>${m.label.replace(/\(.*\)/, "")}</i><b>${m.count || "·"}</b></div>`).join("")}</div>
    </section>
    <section class="card"><h2>사용 날짜 <span>${s.records.length}건</span></h2>${rows ? `<ul>${rows}</ul>` : '<div class="muted">아직 없습니다.</div>'}</section>
    <section class="card coupon"><span class="ico" aria-hidden="true">🎂</span>
      <div class="txt"><b>${year}년 생일 쿠폰</b><div class="muted">${bm ? `생일 ${+bm[1]}월 ${+bm[2]}일` : "생일 미등록"}</div></div>
      <span class="tag ${given ? "ok" : "wait"}">${given ? `${gd.getMonth() + 1}.${gd.getDate()} 지급` : "미지급"}</span></section>
    <footer>본인 확인용 페이지입니다. 링크를 다른 사람에게 보내지 마세요.<br>내용이 다르면 담당자에게 알려 주세요.</footer>`;
}

window.addEventListener("hashchange", load);
load();
