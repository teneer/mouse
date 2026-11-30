import { randomUUID } from "node:crypto";
export function initial() {
  return {
    students: [],
    groups: [],
    eggs: 0,
    scenes: [],
    scene: -1,
    run: null,
    paused: true,
    boards: [],
    sessions: [],
    active: null,
    roles: {},
    praise: [],
    awards: [],
    ledger: [],
    selfVote: false,
  };
}
const id = () => randomUUID();
const check = (ok, msg) => {
  if (!ok) throw Error(msg);
};
const validMedia = (u) =>
  !u || /^https?:\/\//i.test(u) || /^\/media\/[-\da-f]{36}$/.test(u);
const str = (v, max = 2000) =>
  String(v ?? "")
    .trim()
    .slice(0, max);
const label = (v) => {
  const s = str(v);
  check(s, "내용을 입력하세요.");
  return s;
};
const int = (v, min, max) => {
  const n = Number(v);
  check(Number.isInteger(n) && n >= min && n <= max, "숫자 범위를 확인하세요.");
  return n;
};
const find = (rows, key) => {
  const row = rows.find((x) => x.id === key);
  check(row, "대상을 찾을 수 없습니다.");
  return row;
};
const live = (s) => {
  const r = find(s.sessions, s.active);
  check(
    !r.closed && (!r.until || Date.now() < r.until),
    "응답이 마감되었습니다.",
  );
  return r;
};
const voter = (s, key) => find(s.students, key);
export function apply(s, actor, op, p = {}, { storedFile = false } = {}) {
  const teacher = actor === "teacher";
  if (!teacher) voter(s, actor);
  if (!["answer", "praise", "react", "selfPresentation"].includes(op))
    check(teacher, "교사 권한이 필요합니다.");
  switch (op) {
    case "roster": {
      check(!s.active, "평가 종료 후 명단을 갱신하세요.");
      const allowed = (k) =>
        /^[\p{L}\p{N}_-]{1,120}$/u.test(k) &&
        !["teacher", "board", "constructor", "prototype", "__proto__"].includes(
          k,
        );
      check(
        p.students.every((r) => allowed(r.id)),
        "유효하지 않은 학생 ID",
      );
      const rows = p.students.map((r) => ({
        id: label(r.id),
        name: label(r.name),
        group: str(r.group),
        number: str(r.number),
      }));
      check(
        new Set(rows.map((r) => r.id)).size === rows.length,
        "중복 학생 ID",
      );
      s.students = rows;
      s.groups = p.groups.map((r) => ({
        id: label(r.id),
        name: label(r.name),
        score: int(r.score, -1e9, 1e9),
      }));
      s.eggs = int(p.eggs, -1e9, 1e9);
      break;
    }
    case "scores":
      s.groups = p.groups.map((r) => ({
        id: label(r.id),
        name: label(r.name),
        score: int(r.score, -1e9, 1e9),
      }));
      s.eggs = int(p.eggs, -1e9, 1e9);
      break;
    case "lessonImport": {
      check(
        Array.isArray(p.scenes) &&
          p.scenes.length > 0 &&
          p.scenes.length <= 200,
        "장면은 1~200개로 구성하세요.",
      );
      for (const scene of p.scenes) apply(s, "teacher", "scene", scene);
      break;
    }
    case "characterCue": {
      const scene = find(s.scenes, p.scene);
      const actor = (scene.cast || [])[
        int(p.index, 0, Math.max(0, (scene.cast || []).length - 1))
      ];
      check(actor, "등장인물을 먼저 등록하세요.");
      s.cue = {
        id: id(),
        scene: scene.id,
        ...actor,
        pose: actor.poses[Math.floor(Math.random() * actor.poses.length)],
      };
      break;
    }
    case "sceneEdit": {
      const scene = find(s.scenes, p.id);
      scene.title = label(p.title);
      scene.text = str(p.text);
      break;
    }
    case "roleSchedule": {
      voter(s, p.subject);
      check(s.roles[p.subject], "역할을 먼저 등록하세요.");
      const at = Number(p.at);
      check(Number.isFinite(at) && at > Date.now(), "미래 시각을 선택하세요.");
      (s.schedules ??= []).push({
        id: id(),
        subject: p.subject,
        at,
        done: false,
      });
      break;
    }
    case "retrySchedule": {
      const item = find(s.schedules || [], p.id);
      check(!item.done && !s.active, "평가 중이거나 처리된 예약입니다.");
      apply(s, "teacher", "start", {
        kind: "role",
        subject: item.subject,
        title: s.roles[item.subject].title,
      });
      item.done = true;
      break;
    }
    case "scene": {
      const media = str(p.media),
        character = str(p.character),
        audio = str(p.audio);
      for (const u of [media, character, audio])
        check(validMedia(u), "자료 주소 오류");
      if (Number(p.endSec))
        check(
          Number(p.endSec) > Number(p.startSec || 0),
          "종료 초는 시작 초보다 커야 합니다.",
        );
      if (p.mediaType === "youtube") {
        const u = new URL(media);
        const key =
          u.hostname === "youtu.be"
            ? u.pathname.slice(1)
            : ["www.youtube.com", "youtube.com", "m.youtube.com"].includes(
                  u.hostname,
                )
              ? u.searchParams.get("v") || u.pathname.split("/embed/")[1]
              : "";
        check(
          /^[a-zA-Z0-9_-]{11}$/.test(key || ""),
          "유튜브 영상 주소를 확인하세요.",
        );
      }
      const cast = (p.cast || []).map((person) => {
        const poses = (person.poses || []).map((v) => str(v));
        const audio = str(person.audio);
        check(
          poses.every(validMedia) && validMedia(audio),
          "캐릭터 자산 주소 오류",
        );
        return {
          name: label(person.name),
          role: str(person.role),
          line: str(person.line),
          poses,
          audio,
        };
      });
      s.scenes.push({
        id: id(),
        cast,
        title: label(p.title),
        text: str(p.text),
        audio,
        optional: !!p.optional,
        media,
        startSec: int(p.startSec || 0, 0, 86400),
        endSec: int(p.endSec || 0, 0, 86400),
        mediaType: ["image", "video", "pdf", "youtube"].includes(p.mediaType)
          ? p.mediaType
          : "image",
        character,
        x: int(p.x ?? 75, 0, 100),
        y: int(p.y ?? 45, 0, 100),
        size: int(p.size ?? 22, 5, 80),
      });
      break;
    }
    case "navigate":
      s.cue = null;
      s.video = null;
      check(!s.active, "평가를 종료한 뒤 장면을 이동하세요.");
      s.scene = int(p.index, 0, s.scenes.length - 1);
      if (!s.run) s.run = id();
      s.paused = false;
      break;
    case "video":
      check(["play", "pause", "seek"].includes(p.command), "영상 명령 오류");
      s.video = {
        id: id(),
        scene: s.scenes[s.scene]?.id,
        command: p.command,
        time: int(p.time || 0, 0, 86400),
      };
      break;
    case "character": {
      const scene = find(s.scenes, p.id);
      scene.x = int(p.x, 0, 100);
      scene.y = int(p.y, 0, 100);
      scene.size = int(p.size, 5, 80);
      break;
    }
    case "curtain":
      s.curtain = !!p.value;
      break;
    case "pause":
      s.paused = !!p.value;
      break;
    case "endRun":
      check(!s.active, "평가를 먼저 종료하세요.");
      s.scene = -1;
      s.run = null;
      s.paused = true;
      break;
    case "role":
      voter(s, p.student);
      p.evaluators.forEach((k) => voter(s, k));
      s.roles[p.student] = {
        title: label(p.title),
        task: str(p.task),
        evaluators: [...new Set(p.evaluators)],
      };
      break;
    case "selfAllowed":
      s.selfVote = !!p.value;
      break;
    case "selfPresentation":
      check(!teacher && s.selfVote, "자기 발표 평가가 허용되지 않았습니다.");
      p = {
        kind: "presentation",
        subject: actor,
        decision: "인정?",
        title: "자기 발표",
        seconds: 60,
      };
    // falls through
    case "start": {
      check(!s.active, "진행 중인 활동을 먼저 종료하세요.");
      const kind = p.kind;
      check(
        [
          "presentation",
          "sticker",
          "role",
          "choice",
          "text",
          "practice",
          "attachment",
          "praise",
        ].includes(kind),
        "활동 유형 오류",
      );
      const subject = p.subject || null;
      if (subject) voter(s, subject);
      let targets = s.students.map((r) => r.id);
      if (kind === "presentation") {
        check(
          subject && ["O", "X", "인정?"].includes(p.decision),
          "발표자와 교사 판단을 지정하세요.",
        );
      }
      if (kind === "role") {
        check(subject && s.roles[subject], "역할을 먼저 등록하세요.");
        targets = s.roles[subject].evaluators;
      }
      if (kind === "practice")
        check(/^https?:\/\//i.test(p.url), "실습 주소를 확인하세요.");
      const choices = kind === "choice" ? p.choices.map((x) => label(x)) : [];
      if (kind === "choice")
        check(
          choices.length > 1 && choices.includes(p.correct),
          "선택지와 정답을 확인하세요.",
        );
      const r = {
        id: id(),
        activity: p.activity || id(),
        run: s.run,
        scene: s.scenes[s.scene]?.id,
        title: label(p.title),
        url: kind === "practice" ? p.url : null,
        kind,
        subject,
        targets,
        roster: structuredClone(s.students),
        decision: p.decision || null,
        choices,
        correct: kind === "choice" ? p.correct : null,
        budget: kind === "sticker" ? int(p.budget, 1, 999) : null,
        until: p.seconds ? Date.now() + int(p.seconds, 1, 86400) * 1000 : null,
        answers: {},
        closed: false,
      };
      s.sessions.push(r);
      s.active = r.id;
      break;
    }
    case "recommend": {
      const r = find(s.sessions, p.session);
      check(
        r.closed && r.kind === "choice",
        "마감한 객관식 활동을 선택하세요.",
      );
      const answers = Object.values(r.answers);
      check(answers.length, "제출된 응답이 없습니다.");
      const threshold = int(p.threshold, 0, 100),
        pct = (100 * answers.filter((a) => a.correct).length) / answers.length;
      r.recommendation = {
        index: int(pct >= threshold ? p.high : p.low, 0, s.scenes.length - 1),
        threshold,
        percent: pct,
        basis: "제출 응답",
        approved: false,
      };
      break;
    }
    case "approve": {
      const r = find(s.sessions, p.session);
      check(
        r.recommendation && !r.recommendation.approved,
        "추천을 먼저 생성하세요.",
      );
      apply(s, "teacher", "navigate", { index: r.recommendation.index });
      r.recommendation.approved = true;
      break;
    }
    case "oral":
      voter(s, p.subject);
      check(["상", "중", "하"].includes(p.value), "평가 오류");
      s.ledger.push({
        id: id(),
        kind: "구두평가",
        activity: label(p.activity),
        student: p.subject,
        value: p.value,
        run: s.run,
        scene: s.scenes[s.scene]?.id,
        at: Date.now(),
      });
      break;
    case "answer": {
      check(!teacher, "학생 화면을 사용하세요.");
      const r = live(s);
      check(
        r.id === p.session && r.targets.includes(actor),
        "응답 대상이 아닙니다.",
      );
      if (Object.hasOwn(r.answers, actor)) {
        check(
          JSON.stringify(r.answers[actor].value) === JSON.stringify(p.value),
          "이미 제출했습니다.",
        );
        break;
      }
      let v = p.value;
      if (["presentation", "role"].includes(r.kind))
        check(["O", "X"].includes(v), "O 또는 X를 선택하세요.");
      else if (r.kind === "choice") check(r.choices.includes(v), "선택지 오류");
      else if (r.kind === "text") v = label(v);
      else if (r.kind === "attachment") {
        check(
          storedFile && v?.storage === "drive" && typeof v.fileId === "string",
          "Drive 저장을 확인하세요.",
        );
      } else if (r.kind === "practice") {
        check(
          storedFile && typeof v?.fileId === "string",
          "Drive에서 파일 저장을 확인한 뒤 제출하세요.",
        );
      } else if (r.kind === "sticker") {
        const me = find(r.roster, actor);
        let sum = 0;
        check(me.group && v && typeof v === "object", "모둠을 확인하세요.");
        for (const [k, n] of Object.entries(v)) {
          check(
            k !== actor && find(r.roster, k).group === me.group,
            "같은 모둠의 다른 학생만 선택하세요.",
          );
          sum += int(n, 0, r.budget);
        }
        check(sum <= r.budget, "배분 수량 초과");
      } else throw Error("해당 활동에서 제출할 수 없습니다.");
      r.answers[actor] = {
        value: v,
        at: Date.now(),
        correct: r.kind === "choice" ? v === r.correct : null,
      };
      break;
    }
    case "close": {
      const r = find(s.sessions, s.active);
      r.closed = true;
      r.closedAt = Date.now();
      s.active = null;
      if (r.kind === "presentation" && r.decision !== "인정?")
        r.result = r.decision;
      break;
    }
    case "judge": {
      const r = find(s.sessions, p.session);
      check(
        !r.settled &&
          r.closed &&
          ["presentation", "role"].includes(r.kind) &&
          ["O", "X"].includes(p.value),
        "판정 대상 오류",
      );
      r.result = p.value;
      s.ledger.push({
        id: id(),
        kind: "교사판정",
        session: r.id,
        value: p.value,
        at: Date.now(),
      });
      break;
    }
    case "settle": {
      const r = find(s.sessions, p.session);
      check(
        r.closed && r.kind === "presentation" && !r.settled,
        "미정산 발표를 선택하세요.",
      );
      const votes = Object.values(r.answers).map((x) => x.value),
        yes = votes.filter((x) => x === "O").length;
      check(["참여자", "대상자"].includes(p.basis), "분모를 선택하세요.");
      const n = p.basis === "참여자" ? votes.length : r.targets.length;
      check(n > 0, "평가 대상이 없습니다.");
      const minimum = int(p.minimum, 1, n),
        passed = yes >= minimum,
        unanimous = yes === n;
      if (r.decision === "인정?" && !r.result) {
        check(
          yes > n / 2 || votes.filter((x) => x === "X").length > n / 2,
          "과반이 없습니다. 교사 판정이 필요합니다.",
        );
        r.result = yes > n / 2 ? "O" : "X";
      }
      const record = (student, value, reason) => {
        if (value)
          s.ledger.push({
            id: id(),
            kind: "인정점수",
            session: r.id,
            student,
            value,
            reason,
            at: Date.now(),
          });
      };
      const regular = int(p.reward, 0, 999),
        all = int(p.unanimous, 0, 999),
        matched = int(p.match, 0, 999),
        miss = int(p.miss, 0, 999),
        silent = int(p.silent, 0, 999);
      if (r.result === "O" && passed)
        record(
          r.subject,
          unanimous ? (p.stack ? regular + all : all) : regular,
          "발표자",
        );
      for (const k of r.targets) {
        if (k === r.subject) continue;
        const vote = r.answers[k]?.value;
        record(
          k,
          vote ? (vote === r.result ? matched : -miss) : -silent,
          "청중",
        );
      }
      r.settled = {
        basis: p.basis,
        n,
        yes,
        minimum,
        at: Date.now(),
        regular,
        all,
        matched,
        miss,
        silent,
        stack: !!p.stack,
      };
      break;
    }
    case "praiseSettle": {
      const c = find(s.praise, p.card);
      check(!c.settled, "이미 정산했습니다.");
      const votes = Object.values(c.votes);
      check(["참여자", "대상자"].includes(p.basis), "분모를 선택하세요.");
      const n =
        p.basis === "참여자"
          ? votes.length
          : (c.roster || s.students.map((x) => x.id)).length;
      check(
        n > 0 && votes.length >= int(p.participation, 1, n),
        "최소 참여 조건 미충족",
      );
      const yes = votes.filter((v) => v === "인정").length;
      c.result =
        c.result ||
        (yes >= int(p.minimum, 1, n) &&
        ((votes.length - yes) * 100) / n <= int(p.cap, 0, 100)
          ? "인정"
          : "불인정");
      const bonus = int(p.bonus, 0, 999);
      for (const [k, v] of Object.entries(c.votes))
        if (v === c.result && bonus)
          s.ledger.push({
            id: id(),
            kind: "인정점수",
            card: c.id,
            student: k,
            value: bonus,
            reason: "칭찬 결과 일치",
            at: Date.now(),
          });
      c.settled = { at: Date.now(), n, yes, bonus };
      break;
    }
    case "recognition": {
      const r = find(s.sessions, p.session);
      check(r.closed, "활동을 먼저 마감하세요.");
      voter(s, p.student);
      s.ledger.push({
        id: id(),
        kind: "인정점수",
        session: r.id,
        student: p.student,
        value: int(p.value, -999, 999),
        at: Date.now(),
      });
      break;
    }
    case "praise":
      check(!teacher && p.subject !== actor, "다른 학생을 선택하세요.");
      voter(s, p.subject);
      s.praise.push({
        id: id(),
        writer: actor,
        roster: s.students.map((x) => x.id),
        subject: p.subject,
        text: label(p.text),
        votes: {},
        at: Date.now(),
      });
      break;
    case "react": {
      check(!teacher, "학생 화면을 사용하세요.");
      const card = find(s.praise, p.card);
      check(
        !card.result && ["인정", "불인정"].includes(p.value),
        "반응을 확인하세요.",
      );
      card.votes[actor] = p.value;
      break;
    }
    case "praiseJudge": {
      const c = find(s.praise, p.card);
      check(
        !c.settled && ["인정", "불인정"].includes(p.value),
        "판정 오류 또는 정산 완료",
      );
      c.result = p.value;
      break;
    }
    case "award":
      voter(s, p.student);
      check(
        ["노말", "레어", "유니크", "레전더리"].includes(p.rarity),
        "희귀도 오류",
      );
      s.awards.push({
        id: id(),
        student: p.student,
        title: label(p.title),
        type: label(p.type),
        rarity: p.rarity,
        at: Date.now(),
      });
      break;
    default:
      throw Error("알 수 없는 작업");
  }
}
export function view(s, actor) {
  if (actor === "teacher") return s;
  const board = actor === "board";
  if (!board) voter(s, actor);
  const r = s.sessions.find((x) => x.id === s.active);
  const session =
    !board && r?.targets.includes(actor)
      ? {
          id: r.id,
          title: r.title,
          kind: r.kind,
          choices: r.choices,
          url: r.url,
          budget: r.budget,
          until: r.until,
          submitted: Object.hasOwn(r.answers, actor),
          correct: r.answers[actor]?.correct ?? null,
        }
      : null;
  return {
    cue: s.cue || null,
    curtain: !!s.curtain,
    video: s.video || null,
    scene: s.scenes[s.scene] || null,
    paused: s.paused,
    run: s.run,
    session,
    groups: s.groups,
    eggs: s.eggs,
    ...(!board
      ? {
          selfVote: s.selfVote,
          peers: s.students.map(({ id, name, group }) => ({ id, name, group })),
          praise: s.praise.map(({ id, subject, text, votes, result }) => ({
            id,
            subject,
            text,
            mine: votes[actor],
            result,
          })),
          awards: s.awards.filter((x) => x.student === actor),
        }
      : {}),
  };
}
