import { database, collection, provision } from "./repository.mjs";
import { decodeAccess } from "../통합/runtime-url.mjs";
const [project, room] = process.argv.slice(2);
decodeAccess(
  ["FB1", project, "asia-northeast3", room, "0".repeat(48)].join("."),
);
if (!project || !room) throw Error("프로젝트 ID와 고유 학급 ID를 입력하세요.");
const key = await provision(database(project).collection(collection).doc(room));
console.log(
  "교사용 개인 링크 (교사만 보관)\nhttps://teneer.github.io/mouse/" +
    encodeURIComponent("클래스레볼루션") +
    "/" +
    encodeURIComponent("통합") +
    "/index.html#FB1." +
    project +
    ".asia-northeast3." +
    room +
    "." +
    key,
);
