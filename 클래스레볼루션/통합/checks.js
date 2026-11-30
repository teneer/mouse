import { store, uid, todayIso } from "../js/store.js";
import { applyStudentScoreBatch } from "../js/score-engine.js";
export async function roster() {
  if (!store.getState()) await store.init();
  const s = store.getState(),
    students = s.students.filter((x) => !x.trashed);
  return {
    students: students.map((x) => ({
      id: x.id,
      name: x.name,
      number: x.number,
      group: x.groupId || "",
    })),
    eggs: s.growth.eggs,
    groups: s.groups.map((g) => {
      const members = students.filter((x) => x.groupId === g.id),
        sum = members.reduce((a, x) => a + (Number(x.score) || 0), 0);
      return {
        id: g.id,
        name: g.name,
        score:
          (s.wbScoreboard.baseGroupMode === "avg"
            ? Math.floor(sum / (members.length || 1))
            : sum) + Number(s.wbScoreboard.specialGroupScores[g.id] || 0),
      };
    }),
  };
}
let active = "",
  studentFirst = true,
  cards = true,
  detail = "";
export async function checks(root, esc, ledger) {
  if (!store.getState()) await store.init();
  const st = store.getState(),
    tables = st.integratedChecks || [],
    students = st.students.filter((x) => !x.trashed),
    date = todayIso();
  const table =
    tables.find((x) => x.id === active && !x.archived) ||
    tables.find((x) => !x.archived);
  active = table?.id || "";
  const b = (cmd, text, key = "") =>
    '<button data-c="' +
    cmd +
    '" data-id="' +
    esc(key) +
    '">' +
    esc(text) +
    "</button>";
  const items = table?.items.filter((x) => !x.archived) || [],
    outer = studentFirst ? students : items,
    inner = studentFirst ? items : students;
  const cell = (a, z) => {
    const student = studentFirst ? a : z,
      item = studentFirst ? z : a;
    const k = JSON.stringify([date, student.id, item.id]);
    return b("tick", (table.records[k] ? "☑ " : "☐ ") + (z.name || z.title), k);
  };
  const controls = (type, x) =>
    b(type + "Name", "이름", x.id) +
    b(type + "Up", "↑", x.id) +
    b(type + "Down", "↓", x.id) +
    b(type + "Hide", "보관", x.id);
  root.innerHTML =
    "<h2>체크판</h2><section>" +
    b("add", "체크표 추가") +
    tables
      .filter((x) => x.archived)
      .map((x) => b("tableRestore", x.title + " 복원", x.id))
      .join("") +
    tables
      .filter((x) => !x.archived)
      .map((x) => b("open", x.title, x.id))
      .join("") +
    "</section>" +
    (table
      ? "<section><h3>" +
        esc(table.title) +
        "</h3>" +
        controls("table", table) +
        b("newItem", "항목 추가") +
        b("axis", studentFirst ? "학생 중심" : "항목 중심") +
        b("layout", cards ? "카드 보기" : "목록 보기") +
        "<details><summary>항목 편집</summary>" +
        table.items
          .filter((x) => x.archived)
          .map((x) => b("itemRestore", x.title + " 복원", x.id))
          .join("") +
        items
          .map((x) => "<p>" + esc(x.title) + controls("item", x) + "</p>")
          .join("") +
        '</details></section><div class="' +
        (cards ? "grid" : "") +
        '">' +
        outer
          .filter((x) => !detail || detail === x.id)
          .map(
            (a) =>
              "<article><strong>" +
              esc(a.name || a.title) +
              "</strong> " +
              (inner.length <= 3 || detail
                ? inner.map((z) => cell(a, z)).join("")
                : b("detail", "전체 " + inner.length + "개", a.id)) +
              "</article>",
          )
          .join("") +
        "</div>" +
        (detail ? b("back", "전체 보기") : "")
      : "") +
    "<section><h3>인정점수 기록 · 쑥쑥점수 부여</h3>" +
    ledger
      .filter((x) => x.kind === "인정점수")
      .map(
        (x) =>
          "<p>" +
          esc(students.find((y) => y.id === x.student)?.name || x.student) +
          " · 인정점수 " +
          esc(x.value) +
          " " +
          (st.recognitionPayments?.[x.id]
            ? "지급 기록 있음"
            : b("pay", "쑥쑥점수 부여", x.id)) +
          "</p>",
      )
      .join("") +
    "</section>";
  root.onclick = async (e) => {
    const el = e.target.closest("[data-c]");
    if (!el) return;
    const c = el.dataset.c,
      k = el.dataset.id;
    try {
      if (c === "axis") {
        studentFirst = !studentFirst;
        detail = "";
      } else if (c === "layout") cards = !cards;
      else if (c === "open") {
        active = k;
        detail = "";
      } else if (c === "detail") detail = k;
      else if (c === "back") detail = "";
      else if (c === "pay") {
        const x = ledger.find((r) => r.id === k),
          n = Number(prompt("부여할 쑥쑥점수"));
        if (!Number.isInteger(n) || !n) return;
        await applyStudentScoreBatch({
          studentIds: [x.student],
          delta: n,
          reason: "체크표 인정점수 환산",
          recognitionId: x.id,
        });
      } else {
        let name = "";
        if (["add", "newItem", "itemName", "tableName"].includes(c)) {
          name = prompt("이름")?.trim();
          if (!name) return;
        }
        if (
          c.endsWith("Hide") &&
          !confirm("기록을 보존하고 목록에서 보관할까요?")
        )
          return;
        await store.update((s) => {
          const list = (s.integratedChecks ??= []);
          if (c === "add") {
            active = uid("table");
            list.push({ id: active, title: name, items: [], records: {} });
            return;
          }
          if (c === "tableRestore") {
            list.find((x) => x.id === k).archived = false;
            active = k;
            return;
          }
          const t = list.find((x) => x.id === active);
          if (c === "itemRestore") {
            t.items.find((x) => x.id === k).archived = false;
            return;
          }
          if (c === "newItem") {
            t.items.push({ id: uid("item"), title: name });
            return;
          }
          if (c === "tick") {
            t.records[k] = !t.records[k];
            return;
          }
          const rows = c.startsWith("table") ? list : t.items,
            i = rows.findIndex((x) => x.id === k);
          if (c.endsWith("Name")) rows[i].title = name;
          if (c.endsWith("Hide")) {
            rows[i].archived = true;
            active = "";
            detail = "";
          }
          if (c.endsWith("Up") || c.endsWith("Down")) {
            const j = i + (c.endsWith("Up") ? -1 : 1);
            if (j >= 0 && j < rows.length)
              [rows[i], rows[j]] = [rows[j], rows[i]];
          }
        });
      }
      await checks(root, esc, ledger);
    } catch (err) {
      alert(err.message);
    }
  };
}
